/**
 * Phase check (docs/SPEC.md): no investor, agent or crew request (page, API route or
 * server action) returns any deal_internal field.
 *
 * The database already refuses non-admins (supabase/tests/090_deal_internal_rls.test.sql).
 * This scan keeps the app honest as well: internal fields may be named only in admin
 * routes and in the one admin-only data module, and every admin action and page checks
 * the admin role before doing anything. Playwright (tests/e2e/deals.spec.ts) checks the
 * rendered responses of every role for the internal sentinel values.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(ROOT, "src");
const rel = (f: string) => path.relative(ROOT, f).split(path.sep).join("/");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx|js|mjs)$/.test(name) ? [full] : [];
  });
}

const files = walk(SRC).map((f) => ({ file: rel(f), source: readFileSync(f, "utf8") }));

/** Any spelling of the internal table, its module or its money columns. */
export const INTERNAL = /deal[-_]?internal|acquisition[-_]?price|rehab[-_]?(budget|actual)|margin[-_]?cents/i;

const ADMIN_AREA = "src/app/(app)/admin/";
const INTERNAL_MODULE = "src/lib/server/deal-internal.ts";
const GENERATED_TYPES = "src/lib/supabase/database.types.ts";

function mayNameInternalData(file: string): boolean {
  return file.startsWith(ADMIN_AREA) || file === INTERNAL_MODULE || file === GENERATED_TYPES;
}

describe("internal deal data stays in admin code", () => {
  it("the scan finds the source tree", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(files.some((f) => f.file === INTERNAL_MODULE)).toBe(true);
  });

  it("only admin routes and the admin data module name deal_internal or its fields", () => {
    const offenders = files.filter((f) => !mayNameInternalData(f.file) && INTERNAL.test(f.source)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("the admin data module is server-only and checks the admin role in every export", () => {
    const source = files.find((f) => f.file === INTERNAL_MODULE)!.source;
    expect(source).toMatch(/^import "server-only";/m);
    const exported = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
    expect(exported.length).toBeGreaterThan(0);
    for (const [, name, body] of exported) {
      expect(body, `${name} must call requireRole("admin") first`).toMatch(/^\s*(const \w+ = )?await requireRole\("admin"\);/);
    }
  });

  it("every exported admin server action checks the admin role first", () => {
    const actionFiles = files.filter((f) => f.file.startsWith(ADMIN_AREA) && /^\s*["']use server["'];?/m.test(f.source));
    expect(actionFiles.length).toBeGreaterThan(0);
    for (const { file, source } of actionFiles) {
      const exported = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
      for (const [, name, body] of exported) {
        expect(body, `${file}: ${name} must call requireRole("admin") first`).toMatch(
          /^\s*(const \w+ = )?await requireRole\("admin"\);/,
        );
      }
    }
  });

  it("every admin page checks the admin role", () => {
    const pages = files.filter((f) => f.file.startsWith(ADMIN_AREA) && /\/page\.tsx$/.test(f.file));
    expect(pages.length).toBeGreaterThan(0);
    for (const { file, source } of pages) {
      expect(source, `${file} must call requireRole("admin")`).toContain('requireRole("admin")');
    }
  });

  it("no query selects every column (columns are always listed, so new internal columns never leak by default)", () => {
    const offenders = files.filter((f) => /\.select\(\s*["'`]\s*\*\s*["'`]|\.select\(\s*\)/.test(f.source)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("the internal documents bucket is named only by the document server module, the download policy and admin code", () => {
    const allowed = new Set(["src/lib/server/documents.ts", "src/lib/documents/download-policy.ts"]);
    const offenders = files
      .filter((f) => /internal-docs/.test(f.source) && !allowed.has(f.file) && !f.file.startsWith(ADMIN_AREA))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("investor pages never ask for internal-audience documents", () => {
    const investorFiles = files.filter(
      (f) => f.file.startsWith("src/app/(app)/dashboard/") || f.file.startsWith("src/app/(app)/deals/") || f.file.startsWith("src/app/(onboarding)/"),
    );
    expect(investorFiles.length).toBeGreaterThan(0);
    const offenders = investorFiles.filter((f) => /audience["']?\s*[,:=]\s*["']internal["']|eq\(\s*["']audience["']\s*,\s*["']internal/.test(f.source));
    expect(offenders.map((f) => f.file)).toEqual([]);
  });

  it("the pattern catches every spelling it is meant to", () => {
    for (const s of ["deal_internal", "deal-internal", "dealInternal", "acquisition_price_cents", "rehabBudget", "rehab_actual", "marginCents"]) {
      expect(INTERNAL.test(s), s).toBe(true);
    }
    expect(INTERNAL.test("contract_price_cents")).toBe(false);
  });
});

/** Any spelling of the planned renovation cost (Phase 4: admin only). */
export const PLANNED_COST = /planned[-_ ]?cost|plannedCost|admin_scope_item_costs/i;
const SCOPE_COST_MODULE = "src/lib/server/scope-costs.ts";

describe("planned renovation costs stay in admin code", () => {
  it("only admin routes, the scope-cost module and the generated types name the planned cost", () => {
    const allowed = (file: string) => file.startsWith(ADMIN_AREA) || file === SCOPE_COST_MODULE || file === GENERATED_TYPES;
    const offenders = files.filter((f) => !allowed(f.file) && PLANNED_COST.test(f.source)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("the scope-cost module is server-only and checks the admin role in every export", () => {
    const source = files.find((f) => f.file === SCOPE_COST_MODULE)?.source;
    expect(source, `${SCOPE_COST_MODULE} exists`).toBeDefined();
    expect(source).toMatch(/^import "server-only";/m);
    const exported = [...source!.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
    expect(exported.length).toBeGreaterThan(0);
    for (const [, name, body] of exported) {
      expect(body, `${name} must call requireRole("admin") first`).toMatch(/^\s*(const \w+ = )?await requireRole\("admin"\);/);
    }
  });

  it("only admin code imports the scope-cost module", () => {
    const offenders = files
      .filter((f) => /from ["']@\/lib\/server\/scope-costs["']/.test(f.source) && !f.file.startsWith(ADMIN_AREA))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("scope is read through the checklist view outside admin code", () => {
    const offenders = files
      .filter((f) => !f.file.startsWith(ADMIN_AREA) && f.file !== GENERATED_TYPES && /from\(\s*["']scope_items["']\s*\)\s*\.select/.test(f.source))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("the pattern catches every spelling it is meant to", () => {
    for (const s of ["planned_cost_cents", "plannedCost", "planned-cost", "admin_scope_item_costs"]) expect(PLANNED_COST.test(s), s).toBe(true);
  });
});

/** Money words that must never appear in crew screens (docs/SPEC.md: no money anywhere in crew screens). */
export const MONEY = /cents|price|\bcosts?\b|formatCents|money|budget|margin|\$\s?\d|deals\/money|scope-costs|\bdeals\b\s*["'`]?\s*\)/i;
const CREW_AREAS = ["src/app/(app)/crew/", "src/components/crew/", "src/lib/crew/"];

describe("crew screens hold no money", () => {
  const crewFiles = files.filter((f) => CREW_AREAS.some((a) => f.file.startsWith(a)));

  it("the crew app exists", () => {
    expect(crewFiles.length).toBeGreaterThan(3);
  });

  it("no crew file names money, prices, costs or the deals table", () => {
    const offenders = crewFiles.filter((f) => MONEY.test(f.source)).map((f) => `${f.file}: ${f.source.match(MONEY)?.[0]}`);
    expect(offenders).toEqual([]);
  });

  it("crew read properties through crew_properties and scope through the checklist", () => {
    for (const { file, source } of crewFiles) {
      expect(source, file).not.toMatch(/from\(\s*["'](deals|deal_internal|documents|scope_items|property_systems)["']\s*\)/);
    }
  });

  it("the pattern catches what it is meant to", () => {
    for (const s of ["contract_price_cents", "formatCents(", "planned cost", "$1,200", "from \"@/lib/deals/money\"", "from(\"deals\")"]) {
      expect(MONEY.test(s), s).toBe(true);
    }
    for (const s of ["${photo.id}", "Mark done", "scope_item_checklist"]) expect(MONEY.test(s), s).toBe(false);
  });
});

/** Phase 5: AI code runs on the server only, and extraction data stays in admin code. */
describe("AI extraction stays on the server and in admin code", () => {
  const importsFrom = (source: string, prefix: string) => new RegExp(`from ["']@/lib/${prefix}`).test(source);

  it("only server-only files import src/lib/ai", () => {
    const offenders = files
      .filter((f) => importsFrom(f.source, "ai/") && !/^import "server-only";/m.test(f.source))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("every file in src/lib/ai is server-only", () => {
    const aiFiles = files.filter((f) => f.file.startsWith("src/lib/ai/"));
    expect(aiFiles.length).toBeGreaterThan(8);
    for (const { file, source } of aiFiles) expect(source, file).toMatch(/^import "server-only";/m);
  });

  it("no model ID is hard-coded outside the price table (models come from CLAUDE_MODEL_*)", () => {
    const offenders = files
      .filter((f) => f.file !== "src/lib/ai/pricing.ts" && /["'`]claude-(opus|sonnet|haiku|fable|mythos)-/.test(f.source))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("extraction modules are imported only by admin code, the upload action and the cron route", () => {
    const allowed = new Set(["src/app/(app)/documents/actions.ts", "src/app/api/cron/extract-documents/route.ts", "src/lib/server/extraction-jobs.ts"]);
    const offenders = files
      .filter((f) => /from ["']@\/lib\/server\/(extractions|extraction-jobs)["']/.test(f.source))
      .filter((f) => !f.file.startsWith(ADMIN_AREA) && !allowed.has(f.file))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it("the service role is used by the job runner only, not by the AI code or the review module", () => {
    const offenders = files
      .filter((f) => f.file.startsWith("src/lib/ai/") || f.file === "src/lib/server/extractions.ts" || f.file.startsWith(`${ADMIN_AREA}extractions/`))
      .filter((f) => /supabase\/admin["']/.test(f.source))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
    expect(files.find((f) => f.file === "src/lib/server/extraction-jobs.ts")?.source).toMatch(/supabase\/admin["']/);
  });

  it("the review module checks the admin role in every export", () => {
    const source = files.find((f) => f.file === "src/lib/server/extractions.ts")!.source;
    const exported = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
    expect(exported.length).toBeGreaterThan(5);
    for (const [, name, body] of exported) {
      expect(body, `${name} must call requireRole("admin") first`).toMatch(/^\s*(const \w+ = )?await requireRole\("admin"\);/);
    }
  });

  it("no investor, agent or crew code reads extractions or AI usage", () => {
    const outside = files.filter(
      (f) => !f.file.startsWith(ADMIN_AREA) && !["src/lib/server/extractions.ts", "src/lib/server/extraction-jobs.ts", GENERATED_TYPES].includes(f.file),
    );
    const offenders = outside
      .filter((f) => /from\(\s*["'](document_extractions|extraction_validations|ai_usage)["']\s*\)|extraction_validations\(/.test(f.source))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });
});
