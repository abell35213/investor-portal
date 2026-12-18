import { expect, test, type Page, type Response } from "@playwright/test";

import { expectNoA11yViolations, internalSentinels, seedDeal, seedUser, signIn, type SeedKey } from "./support";

/**
 * Phase 2 checks (docs/SPEC.md):
 *  - a member of entity A gets a 404 (and the database zero rows) for entity B's deals;
 *  - no investor, agent or crew response (page, RSC payload or server action) contains any
 *    deal_internal value;
 *  - crew see only live assignments: the seeded expired one is gone.
 * The seed (scripts/seed-users.mjs) gives each entity one deal with sentinel internal
 * numbers; the agent is on the LLC deal only; crew are live on the LLC property and
 * expired on the individual's.
 */

/** Runs `fn` and returns the text of every same-origin HTML, RSC and JSON response. */
async function capture(page: Page, fn: () => Promise<void>): Promise<{ url: string; body: string }[]> {
  const origin = new URL(page.url() === "about:blank" ? "http://127.0.0.1" : page.url()).origin;
  const pending: Promise<{ url: string; body: string }>[] = [];
  const onResponse = (res: Response) => {
    const url = new URL(res.url());
    if (url.origin !== origin) return;
    const type = res.headers()["content-type"] ?? "";
    if (!/text\/html|text\/x-component|application\/json/.test(type)) return;
    pending.push(res.text().then((body) => ({ url: res.url(), body }), () => ({ url: res.url(), body: "" })));
  };
  page.on("response", onResponse);
  try {
    await fn();
    await page.waitForLoadState("networkidle");
  } finally {
    page.off("response", onResponse);
  }
  return Promise.all(pending);
}

function expectNoInternalData(responses: { url: string; body: string }[], who: string) {
  expect(responses.length, `${who}: responses were captured`).toBeGreaterThan(0);
  const sentinels = internalSentinels();
  for (const { url, body } of responses) {
    for (const s of sentinels) {
      expect(body.includes(s), `${who}: ${url} contains internal value ${JSON.stringify(s)}`).toBe(false);
    }
  }
}

/** Fetches the page's RSC (flight) payload directly, as client navigation would. */
async function rscPayload(page: Page, path: string) {
  const res = await page.request.get(path, { headers: { RSC: "1" } });
  return { status: res.status(), body: await res.text() };
}

const INVESTORS: { key: SeedKey; own: "llc" | "individual"; other: "llc" | "individual" }[] = [
  { key: "llcOwner", own: "llc", other: "individual" },
  { key: "llcCoOwner", own: "llc", other: "individual" },
  { key: "individualOwner", own: "individual", other: "llc" },
  { key: "cpaViewer", own: "individual", other: "llc" },
];

for (const { key, own, other } of INVESTORS) {
  test(`${key} sees their own deal, gets a 404 for the other entity's, and never internal numbers`, async ({ page }) => {
    const mine = seedDeal(own);
    const theirs = seedDeal(other);
    await signIn(page, seedUser(key));

    const responses = await capture(page, async () => {
      await page.goto("/dashboard");
      await expect(page.getByRole("link", { name: mine.address })).toBeVisible();
      await expect(page.getByRole("link", { name: theirs.address })).toHaveCount(0);

      await page.getByRole("link", { name: mine.address }).click();
      await expect(page).toHaveURL(new RegExp(`/deals/${mine.id}$`));
      await expect(page.getByRole("heading", { level: 1, name: mine.address })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Your contact" })).toBeVisible();
      // Investors can't move the stage.
      await expect(page.getByRole("button", { name: "Move deal" })).toHaveCount(0);

      const res = await page.goto(`/deals/${theirs.id}`);
      expect(res?.status(), `${key} opening the other entity's deal`).toBe(404);
      await expect(page.getByText(theirs.address)).toHaveCount(0);
    });

    const rsc = await rscPayload(page, `/deals/${theirs.id}`);
    expect(rsc.status).toBe(404);
    expect(rsc.body).not.toContain(theirs.address);
    const ownRsc = await rscPayload(page, `/deals/${mine.id}`);
    expect(ownRsc.status).toBe(200);
    expectNoInternalData([...responses, { url: `RSC /deals/${mine.id}`, body: ownRsc.body }], key);

    for (const path of ["/admin/deals", `/admin/deals/${mine.id}`]) {
      const r = await page.goto(path);
      expect(r?.status(), `${key} opening ${path}`).toBe(404);
    }
  });
}

test("the deal room and dashboard pass an accessibility check", async ({ page }) => {
  await signIn(page, seedUser("llcOwner"));
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: seedDeal("llc").address })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goto(`/deals/${seedDeal("llc").id}`);
  await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("the agent works only their assigned deal, moves its stage, and never sees internal numbers", async ({ page }) => {
  const llc = seedDeal("llc");
  const individual = seedDeal("individual");
  await signIn(page, seedUser("agent"));

  const responses = await capture(page, async () => {
    await page.goto("/agent");
    await expect(page.getByRole("link", { name: llc.address })).toBeVisible();
    await expect(page.getByRole("link", { name: individual.address })).toHaveCount(0);
    await expectNoA11yViolations(page);

    await page.goto(`/deals/${llc.id}`);
    // A server action round trip: move to Leased and back to Renovation.
    await page.getByLabel("Stage").selectOption("leased");
    await page.getByRole("button", { name: "Move deal" }).click();
    await expect(page.getByText("Moved to Leased.")).toBeVisible();
    await page.getByLabel("Stage").selectOption("renovation");
    await page.getByRole("button", { name: "Move deal" }).click();
    await expect(page.getByText("Moved to Renovation.")).toBeVisible();
  });
  expectNoInternalData(responses, "agent");

  for (const path of [`/deals/${individual.id}`, `/admin/deals/${llc.id}`, "/admin/deals", "/dashboard"]) {
    const r = await page.goto(path);
    expect(r?.status(), `agent opening ${path}`).toBe(404);
  }
});

test("crew see only their live property, with no money, and no deal rooms", async ({ page }) => {
  const llc = seedDeal("llc");
  const individual = seedDeal("individual");
  await signIn(page, seedUser("crew"));

  const responses = await capture(page, async () => {
    await page.goto("/crew");
    await expect(page.getByRole("heading", { name: llc.address })).toBeVisible();
    // The individual's property: its crew assignment expired yesterday.
    await expect(page.getByText(individual.address)).toHaveCount(0);
    await expect(page.getByText("$")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });
  expectNoInternalData(responses, "crew");

  for (const path of [`/deals/${llc.id}`, `/deals/${individual.id}`, `/admin/deals/${llc.id}`, "/dashboard"]) {
    const r = await page.goto(path);
    expect(r?.status(), `crew opening ${path}`).toBe(404);
    expect(await page.content()).not.toContain(llc.address);
  }
});

test("admins see the pipeline and the internal numbers (so the checks above can fail)", async ({ page }) => {
  const llc = seedDeal("llc");
  await signIn(page, seedUser("admin"));

  await page.goto("/admin/deals");
  await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Pipeline board/ }).getByRole("link", { name: llc.address })).toBeVisible();
  await expect(page.getByRole("table")).toContainText("Renovation");
  await expectNoA11yViolations(page);

  const responses = await capture(page, async () => {
    await page.goto(`/admin/deals/${llc.id}`);
    await expect(page.getByRole("heading", { name: "Internal numbers" })).toBeVisible();
    await expect(page.getByLabel("Acquisition price")).toHaveValue("123456.78");
  });
  const all = responses.map((r) => r.body).join("\n");
  expect(all).toContain("123456.78");
  await expectNoA11yViolations(page);
});

test("the expiry job refuses callers without the cron secret", async ({ request }) => {
  expect((await request.get("/api/cron/expire-crew-access")).status()).toBe(401);
  expect((await request.get("/api/cron/expire-crew-access", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
});

test("the expiry job ends expired crew access with the secret", async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET is not set for this run");
  const res = await request.get("/api/cron/expire-crew-access", { headers: { Authorization: `Bearer ${secret}` } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(typeof body.ended).toBe("number");
});
