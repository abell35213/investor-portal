import { expect, test } from "@playwright/test";

import { expectNoA11yViolations } from "./support";

test("the root sends signed-out visitors to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
});

test("sign-in page has no WCAG 2.2 AA violations", async ({ page }) => {
  await page.goto("/login");
  await expectNoA11yViolations(page);
});

test("there is no public sign-up", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: /sign up|create account|register/i })).toHaveCount(0);
});

test("PWA manifest is served", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.name).toBe("Investor Portal");
  expect(manifest.display).toBe("standalone");
});
