import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
import { createClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";

import { totp } from "../../scripts/lib/totp.mjs";

/** Written by `npm run seed:users -- --target local` (gitignored). */
export type SeedUser = { email: string; password: string; totpSecret: string; role: string; fullName: string; userId: string };
export type SeedKey =
  | "admin"
  | "agent"
  | "crew"
  | "llcOwner"
  | "llcCoOwner"
  | "individualOwner"
  | "cpaViewer"
  | "deactivated"
  | "spareMobile"
  | "spareDesktop"
  | "freshMobile"
  | "freshDesktop";

let cache: Record<SeedKey, SeedUser> | undefined;
export function seedUser(key: SeedKey): SeedUser {
  if (!cache) {
    try {
      cache = JSON.parse(readFileSync(".seed-credentials.local.json", "utf8")).users;
    } catch {
      throw new Error("Run `npm run seed:users -- --target local` before the e2e tests.");
    }
  }
  return cache![key];
}

export async function submitPassword(page: Page, user: Pick<SeedUser, "email" | "password">) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password").fill(user.password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Password, then the TOTP code: lands on the user's home page. */
export async function signIn(page: Page, user: SeedUser) {
  await submitPassword(page, user);
  await expect(page).toHaveURL(/\/mfa\/verify/);
  await page.getByLabel("6-digit code").fill(totp(user.totpSecret));
  await page.getByRole("button", { name: "Verify" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/mfa"));
}

export async function expectNoA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations).toEqual([]);
}

/** Last email sent to `to` through EMAIL_TRANSPORT=log. */
export function lastEmailTo(to: string): { subject: string; text: string } {
  const file = process.env.EMAIL_OUTBOX_PATH ?? ".outbox/emails.jsonl";
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const mail = lines.reverse().find((m) => m.to === to);
  if (!mail) throw new Error(`no email to ${to} in ${file}`);
  return mail;
}

type SeedFile = {
  deals: Record<"llc" | "individual", { id: string; propertyId: string; address: string }>;
  plannedCosts?: number[];
  internal: {
    acquisition_price_cents: number;
    rehab_budget_cents: number;
    rehab_actual_cents: number;
    margin_cents: number;
    notes: string;
  };
};

let seedFile: SeedFile | undefined;
function readSeed(): SeedFile {
  seedFile ??= JSON.parse(readFileSync(".seed-credentials.local.json", "utf8"));
  if (!seedFile?.deals) throw new Error("Re-run `npm run seed:users -- --target local`: the seed has no deals.");
  return seedFile;
}

/** The seeded deal of each entity: llc (Magnolia Holdings LLC) and individual (Pat Example). */
export function seedDeal(key: "llc" | "individual") {
  return readSeed().deals[key];
}

/**
 * Every way a seeded deal_internal value could show up in a response: raw cents,
 * formatted dollars, form-input dollars, the notes text, and the field names.
 */
export function internalSentinels(): string[] {
  const i = readSeed().internal;
  const money = [i.acquisition_price_cents, i.rehab_budget_cents, i.rehab_actual_cents, i.margin_cents].flatMap((cents) => [
    String(cents),
    (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    (cents / 100).toFixed(2),
  ]);
  return [
    ...money,
    i.notes,
    "deal_internal",
    "acquisition_price",
    "rehab_budget",
    "rehab_actual",
    "margin_cents",
    "acquisitionPrice",
    "rehabBudget",
    "rehabActual",
  ];
}

/**
 * Every way a seeded planned renovation cost (admin only, Phase 4) could show up in a response:
 * raw cents, formatted dollars, form-input dollars, and the column's names.
 */
export function plannedCostSentinels(): string[] {
  const costs = readSeed().plannedCosts;
  if (!costs?.length) throw new Error("Re-run `npm run seed:users -- --target local`: the seed has no planned costs.");
  return [
    ...costs.flatMap((cents) => [
      String(cents),
      (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      (cents / 100).toFixed(2),
    ]),
    "planned_cost",
    "plannedCost",
    "admin_scope_item_costs",
  ];
}

/**
 * Service-role client for test setup and for reading what the app recorded (audit_log,
 * acknowledgments). LOCAL stack only: the keys come from .env.local written for CI.
 */
export function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error("serviceClient() runs against the local Supabase stack only.");
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}
