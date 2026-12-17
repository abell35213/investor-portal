#!/usr/bin/env node
/**
 * Build guard. Fails (exit 1) when:
 *  1. A secret-looking variable name starts with NEXT_PUBLIC_ (Next.js would ship it to the browser).
 *  2. The service-role client (src/lib/supabase/admin.ts) is imported by a file that does not
 *     itself `import "server-only"`, or by a Client Component.
 *  3. admin.ts does not start with `import "server-only"`.
 *  4. Any file in src/ other than admin.ts reads SUPABASE_SERVICE_ROLE_KEY.
 *
 * Usage: node scripts/check-secrets.mjs   (run from the repo root; CI runs it on every push)
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Public by design: the anon/publishable key only grants what RLS allows. */
export const PUBLIC_ALLOWLIST = new Set([
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
]);

const SECRET_WORDS = /(SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|PASSWD|TOKEN|CREDENTIAL|API_KEY|ACCESS_KEY|_KEY$|^KEY$|DSN|WEBHOOK)/;

/**
 * Returns NEXT_PUBLIC_ names in `text` that look like secrets, or whose unprefixed
 * name is one of `knownSecretNames` (a public copy of a secret declared in .env.example).
 */
export function findPublicSecretNames(text, knownSecretNames = new Set()) {
  const found = new Set();
  for (const [name] of text.matchAll(/\bNEXT_PUBLIC_[A-Z0-9_]+\b/g)) {
    if (PUBLIC_ALLOWLIST.has(name)) continue;
    const bare = name.slice("NEXT_PUBLIC_".length);
    if (SECRET_WORDS.test(bare) || knownSecretNames.has(bare)) found.add(name);
  }
  return [...found];
}

/** Secret names = every non-NEXT_PUBLIC_ variable declared in an env template. */
export function secretNamesFromEnvTemplate(text) {
  const names = new Set();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/.exec(line);
    if (m && !m[1].startsWith("NEXT_PUBLIC_")) names.add(m[1]);
  }
  return names;
}

const IMPORT_SPECIFIERS =
  /(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|export\s[^'"]*?from\s*)["']([^"']+)["']/g;

/** Module specifiers imported (statically, dynamically, via require or re-export) by `source`. */
export function importedSpecifiers(source) {
  return [...source.matchAll(IMPORT_SPECIFIERS)].map((m) => m[1]);
}

/** True if `specifier`, imported from `fromFile`, resolves to `adminFile` (no extension needed). */
export function resolvesToAdmin(specifier, fromFile, adminFile, srcDir) {
  let target;
  if (specifier.startsWith("@/")) target = path.join(srcDir, specifier.slice(2));
  else if (specifier.startsWith(".")) target = path.resolve(path.dirname(fromFile), specifier);
  else return false;
  const strip = (p) => p.replace(/\.(ts|tsx|js|mjs|cjs|jsx)$/, "").replace(/[\\/]index$/, "");
  return strip(target) === strip(adminFile);
}

const SERVER_ONLY_IMPORT = /^\s*import\s+["']server-only["'];?\s*$/m;
const USE_CLIENT = /^\s*["']use client["'];?\s*$/m;

/** First statement, ignoring comments and blank lines. */
export function firstStatement(source) {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  return withoutComments.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? "";
}

/**
 * Checks one source file for service-role misuse. Returns a list of problems.
 * `file` must be an absolute path.
 */
export function checkServiceRoleUsage(file, source, { adminFile, srcDir }) {
  const problems = [];
  const rel = path.relative(path.dirname(srcDir), file);

  if (file === adminFile) {
    if (!/^import\s+["']server-only["'];?$/.test(firstStatement(source))) {
      problems.push(`${rel}: must start with import "server-only"`);
    }
    return problems;
  }

  const importsAdmin = importedSpecifiers(source).some((s) =>
    resolvesToAdmin(s, file, adminFile, srcDir),
  );
  if (importsAdmin) {
    if (USE_CLIENT.test(source)) {
      problems.push(`${rel}: a Client Component imports the service-role client`);
    } else if (!SERVER_ONLY_IMPORT.test(source)) {
      problems.push(`${rel}: imports the service-role client but does not import "server-only"`);
    }
  }

  if (file.startsWith(srcDir + path.sep) && /SUPABASE_SERVICE_ROLE_KEY/.test(source)) {
    problems.push(`${rel}: reads SUPABASE_SERVICE_ROLE_KEY; only src/lib/supabase/admin.ts may`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", ".vercel", "coverage", "playwright-report", "test-results"]);
const SKIP_FILES = new Set(["package-lock.json"]);
const TEXT_EXT = /\.(m?[jt]sx?|cjs|json|jsonc|ya?ml|toml|md|sql|sh|css|html|txt)$|(^|\/)\.env[^/]*$|(^|\/)Dockerfile$/;
const CODE_EXT = /\.(m?[jt]sx?|cjs)$/;
const TEST_FILE = /(^|\/)tests\/|\.(test|spec)\.[cm]?[jt]sx?$/;

function listFiles(root) {
  try {
    const out = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" });
    // Also scan local env files, which are gitignored but are where mistakes start.
    const envFiles = readdirSync(root).filter((f) => f.startsWith(".env"));
    return [...new Set([...out.split("\n").filter(Boolean), ...envFiles])];
  } catch {
    const files = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (SKIP_DIRS.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(path.relative(root, full));
      }
    };
    walk(root);
    return files;
  }
}

export function run(root = process.cwd()) {
  const srcDir = path.join(root, "src");
  const adminFile = path.join(srcDir, "lib", "supabase", "admin.ts");
  const problems = [];

  const templatePath = path.join(root, ".env.example");
  const knownSecrets = existsSync(templatePath)
    ? secretNamesFromEnvTemplate(readFileSync(templatePath, "utf8"))
    : new Set();

  if (!existsSync(adminFile)) problems.push("src/lib/supabase/admin.ts is missing");

  for (const rel of listFiles(root)) {
    if (rel.split(/[\\/]/).some((part) => SKIP_DIRS.has(part)) || SKIP_FILES.has(path.basename(rel))) continue;
    if (!TEXT_EXT.test(rel)) continue;
    const file = path.join(root, rel);
    if (!existsSync(file)) continue;
    const source = readFileSync(file, "utf8");

    for (const name of findPublicSecretNames(source, knownSecrets)) {
      problems.push(`${rel}: ${name} looks like a secret but has the NEXT_PUBLIC_ prefix`);
    }
    // Test files hold import strings as fixtures; they still get the NEXT_PUBLIC_ scan above.
    if (CODE_EXT.test(rel) && !TEST_FILE.test(rel)) {
      problems.push(...checkServiceRoleUsage(file, source, { adminFile, srcDir }));
    }
  }
  return problems;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const problems = run(root);
  if (problems.length > 0) {
    console.error("check-secrets: FAILED\n" + problems.map((p) => `  - ${p}`).join("\n"));
    process.exit(1);
  }
  console.log("check-secrets: OK (no public secrets, service-role client only in server-only files)");
}
