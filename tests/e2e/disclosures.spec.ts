import { expect, test } from "@playwright/test";

import catalog from "../../src/lib/disclosures/catalog.json";
import { expectNoA11yViolations, seedUser, serviceClient, signIn } from "./support";

/**
 * Phase 3 check: an investor who hasn't accepted the first-login disclosures reaches nothing
 * else, and each acceptance is stored with its version. The seed creates a never-accepted
 * investor per browser project (acknowledgments are append-only, so each run gets new ones).
 */
test("a new investor must accept every disclosure before anything else loads", async ({ page }, testInfo) => {
  const user = seedUser(testInfo.project.name === "mobile" ? "freshMobile" : "freshDesktop");
  await signIn(page, user);
  await expect(page).toHaveURL(/\/disclosures$/);
  await expect(page.getByRole("heading", { level: 1, name: "Before you start" })).toBeVisible();
  for (const d of catalog.disclosures) {
    await expect(page.getByRole("heading", { name: new RegExp(d.title) })).toBeVisible();
  }
  await expectNoA11yViolations(page);

  // Every other page sends them back; APIs refuse.
  for (const path of ["/dashboard", "/account", "/chat", "/"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/disclosures$/);
  }
  const api = await page.request.get("/api/documents/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11/download", { maxRedirects: 0 });
  expect(api.status()).toBe(403);

  // All boxes are required.
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect(page.getByRole("alert").first()).toContainText("tick every disclosure");
  await expect(page).toHaveURL(/\/disclosures$/);

  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Accept and continue" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Stored with the version accepted, the IP address and the browser.
  const { data } = await serviceClient()
    .from("acknowledgments")
    .select("disclosure_key, version, user_agent, document_id")
    .eq("user_id", user.userId)
    .order("disclosure_key");
  expect(data?.map((a) => `${a.disclosure_key}@${a.version}`)).toEqual(
    catalog.disclosures.map((d) => `${d.key}@${d.version}`).sort(),
  );
  expect(data?.every((a) => a.document_id === null && !!a.user_agent)).toBe(true);

  // The screen doesn't come back.
  await page.goto("/disclosures");
  await expect(page).toHaveURL(/\/dashboard$/);
});
