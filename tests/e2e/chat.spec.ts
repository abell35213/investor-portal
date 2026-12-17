import { expect, test } from "@playwright/test";

import { seedUser, signIn, type SeedKey } from "./support";

test("a viewer cannot reach the chat page or the chat API", async ({ page }) => {
  await signIn(page, seedUser("cpaViewer"));
  await expect(page).toHaveURL(/\/dashboard$/);

  const res = await page.goto("/chat");
  expect(res?.status()).toBe(404);

  const api = await page.request.post("/api/chat", { data: { message: "hello" } });
  expect(api.status()).toBe(403);
  await expect(page.getByRole("link", { name: "Assistant" })).toHaveCount(0);
});

for (const key of ["llcOwner", "llcCoOwner"] as SeedKey[]) {
  test(`${key} can open the chat page`, async ({ page }) => {
    await signIn(page, seedUser(key));
    await expect(page).toHaveURL(/\/dashboard$/);
    const res = await page.goto("/chat");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "Assistant" })).toBeVisible();
  });
}

test("the chat API refuses anonymous callers", async ({ request }) => {
  const res = await request.post("/api/chat", { data: { message: "hello" } });
  expect(res.status()).toBe(401);
});
