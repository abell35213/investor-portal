import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";

import { seedUser, signIn, submitPassword } from "./support";

const FAILED = "That email and password don't match an active account.";

test("a deactivated user cannot sign in", async ({ page }) => {
  await submitPassword(page, seedUser("deactivated"));
  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("an admin deactivates a user: open sessions end and sign-in is refused", async ({ browser }, testInfo) => {
  const target = seedUser(testInfo.project.name === "mobile" ? "spareMobile" : "spareDesktop");
  await reactivate(target.userId); // make the test repeatable

  const victim = await browser.newContext();
  const victimPage = await victim.newPage();
  await signIn(victimPage, target);
  await expect(victimPage).toHaveURL(/\/crew$/);

  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await signIn(adminPage, seedUser("admin"));
  await adminPage.goto("/admin/users");
  await adminPage.getByRole("link", { name: target.fullName }).click();
  await adminPage.getByRole("checkbox", { name: /Deactivate/ }).check();
  await adminPage.getByRole("button", { name: "Deactivate user" }).click();
  await expect(adminPage.getByRole("definition").filter({ hasText: /^Deactivated/ })).toBeVisible();

  await victimPage.goto("/crew");
  await expect(victimPage).toHaveURL(/\/login/);

  await submitPassword(victimPage, target);
  await expect(victimPage.getByText(FAILED)).toBeVisible();

  await victim.close();
  await adminContext.close();
});

/** Test setup only: undo an earlier run's deactivation with the local service role. */
async function reactivate(userId: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error("e2e setup runs against local Supabase only");
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const ban = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
  if (ban.error) throw ban.error;
  const profile = await admin.from("profiles").update({ deactivated_at: null }).eq("id", userId);
  if (profile.error) throw profile.error;
}
