import { expect, test } from "@playwright/test";

import { expectNoA11yViolations, seedUser, signIn, submitPassword, type SeedKey } from "./support";

const HOMES: { key: SeedKey; path: string; heading: string }[] = [
  { key: "admin", path: "/admin", heading: "Admin" },
  { key: "agent", path: "/agent", heading: "My deals" },
  { key: "crew", path: "/crew", heading: "My properties" },
  { key: "llcOwner", path: "/dashboard", heading: "Your investments" },
  { key: "llcCoOwner", path: "/dashboard", heading: "Your investments" },
  { key: "individualOwner", path: "/dashboard", heading: "Your investments" },
  { key: "cpaViewer", path: "/dashboard", heading: "Your investments" },
];
const ALL_HOMES = ["/admin", "/agent", "/crew", "/dashboard"];

for (const { key, path, heading } of HOMES) {
  test(`${key} signs in with a password and a TOTP code and lands on ${path}`, async ({ page }) => {
    await signIn(page, seedUser(key));
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();

    for (const other of ALL_HOMES.filter((p) => p !== path)) {
      const res = await page.goto(other);
      expect(res?.status(), `${key} opening ${other}`).toBe(404);
    }
  });
}

test("a password alone (aal1) reaches no page but the code prompt", async ({ page }) => {
  await submitPassword(page, seedUser("llcOwner"));
  await expect(page).toHaveURL(/\/mfa\/verify/);
  await expectNoA11yViolations(page);
  for (const path of ["/dashboard", "/account", "/admin", "/chat"]) {
    await page.goto(path);
    await expect(page, `aal1 opening ${path}`).toHaveURL(/\/mfa\/verify/);
  }
});

test("a wrong TOTP code is refused", async ({ page }) => {
  await submitPassword(page, seedUser("crew"));
  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText(/code/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/mfa\/verify/);
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("sign out ends the session", async ({ page }) => {
  await signIn(page, seedUser("agent"));
  await expect(page).toHaveURL(/\/agent$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/agent");
  await expect(page).toHaveURL(/\/login/);
});
