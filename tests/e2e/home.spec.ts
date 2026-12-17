import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("home page shows the coming-soon message", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Investor Portal");
  await expect(
    page.getByRole("heading", { level: 1, name: "Investor Portal - coming soon" }),
  ).toBeVisible();
});

test("home page has no WCAG 2.2 AA violations", async ({ page }) => {
  await page.goto("/");
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});

test("PWA manifest is served", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.name).toBe("Investor Portal");
  expect(manifest.display).toBe("standalone");
});
