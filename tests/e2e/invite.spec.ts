import { expect, test } from "@playwright/test";

import { totp } from "../../scripts/lib/totp.mjs";
import { expectNoA11yViolations, lastEmailTo, seedUser, signIn } from "./support";

test("an invited staff member sets a password, enrolls TOTP and gets 10 recovery codes once", async ({ browser }, testInfo) => {
  const email = `e2e.${testInfo.project.name}.${Date.now()}@example.com`;

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, seedUser("admin"));
  await adminPage.goto("/admin/invitations");
  const form = adminPage.getByRole("form", { name: "Invite staff" });
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Role").selectOption("crew");
  await form.getByRole("button", { name: "Send staff invitation" }).click();
  await expect(form.getByRole("status")).toBeVisible();
  await adminContext.close();

  const link = lastEmailTo(email).text.match(/\/invite\/[A-Za-z0-9_-]+/)?.[0];
  expect(link).toBeTruthy();

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(link!);
  await expectNoA11yViolations(page);
  await page.getByLabel("Full name").fill("Invited Crew Member");
  await page.getByLabel("Password", { exact: true }).fill("Invited-Password-2026");
  await page.getByLabel("Confirm password").fill("Invited-Password-2026");
  await page.getByRole("button", { name: "Create account" }).click();

  // Two-factor enrollment comes before any other page.
  await expect(page).toHaveURL(/\/mfa\/setup/);
  await page.goto("/crew");
  await expect(page).toHaveURL(/\/mfa\/setup/);
  await expect(page.getByRole("img", { name: /QR code/i })).toBeVisible();
  await expectNoA11yViolations(page);

  const secret = (await page.getByTestId("totp-secret").textContent())!.replace(/\s/g, "");
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Turn on two-factor" }).click();

  const codes = page.getByTestId("recovery-codes").getByRole("listitem");
  await expect(codes).toHaveCount(10);
  await expect(codes.first()).toHaveText(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/);
  await page.getByRole("link", { name: /continue/i }).click();
  await expect(page).toHaveURL(/\/crew$/);

  // The codes are never shown again, and the invitation works only once.
  await page.goto("/mfa/setup");
  await expect(page).toHaveURL(/\/crew$/);
  await expect(page.getByTestId("recovery-codes")).toHaveCount(0);
  await context.close();

  const fresh = await browser.newContext();
  const again = await fresh.newPage();
  await again.goto(link!);
  await expect(again.getByRole("button", { name: "Create account" })).toHaveCount(0);
  await fresh.close();
});
