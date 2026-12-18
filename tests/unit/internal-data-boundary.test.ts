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
