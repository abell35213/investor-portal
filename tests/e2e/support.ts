import { readFileSync } from "node:fs";

import AxeBuilder from "@axe-core/playwright";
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
  | "spareDesktop";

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
