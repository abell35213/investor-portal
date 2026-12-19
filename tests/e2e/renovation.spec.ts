import { expect, test, type Page, type Response } from "@playwright/test";
import sharp from "sharp";

import { expectNoA11yViolations, internalSentinels, plannedCostSentinels, seedDeal, seedUser, serviceClient, signIn } from "./support";

/**
 * Phase 4 checks (docs/SPEC.md):
 *  - crew upload from a phone (camera input, compression, queue) only to assigned, unexpired
 *    properties, and the stored photo carries no EXIF;
 *  - crew get a 403 on the document and financial APIs and a 404 on an expired property;
 *  - investors see scope, systems and a keyboard-operable gallery and slider, and never receive
 *    planned_cost_cents (or any deal_internal value) in any response;
 *  - viewers get no renovation data; admins relabel, choose the cover and pair photos.
 * The seed (scripts/seed-users.mjs) puts scope with sentinel planned costs and two systems on the
 * LLC deal; crew are live on the LLC property and expired on the individual's.
 * The tests share state (photos uploaded by crew are curated by the admin, then viewed), so they
 * run in order.
 */
test.describe.configure({ mode: "serial" });

/** A phone-sized JPEG that carries EXIF with a GPS position, as a real camera photo would. */
async function cameraJpeg(color: { r: number; g: number; b: number }): Promise<Buffer> {
  return sharp({ create: { width: 2400, height: 1800, channels: 3, background: color } })
    .withExif({
      IFD0: { Make: "E2EPhone", Model: "Crew Cam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "33/1 31/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "86/1 48/1 0/1" },
    })
    .jpeg({ quality: 95 })
    .toBuffer();
}

/** Runs `fn` and returns the text of every same-origin HTML, RSC and JSON response. */
async function capture(page: Page, fn: () => Promise<void>): Promise<{ url: string; body: string }[]> {
  const pending: Promise<{ url: string; body: string }>[] = [];
  const onResponse = (res: Response) => {
    const type = res.headers()["content-type"] ?? "";
    if (!/text\/html|text\/x-component|application\/json/.test(type)) return;
    if (!res.url().startsWith(new URL(page.url() === "about:blank" ? "http://127.0.0.1" : page.url()).origin)) return;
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

function expectNoCostsOrInternalData(responses: { url: string; body: string }[], who: string) {
  expect(responses.length, `${who}: responses were captured`).toBeGreaterThan(0);
  const sentinels = [...plannedCostSentinels(), ...internalSentinels()];
  for (const { url, body } of responses) {
    for (const s of sentinels) {
      expect(body.includes(s), `${who}: ${url} contains ${JSON.stringify(s)}`).toBe(false);
    }
  }
}

async function takePhoto(
  page: Page,
  phase: "Before" | "During" | "After",
  target: { scopeItem: string } | { room: string },
  color: { r: number; g: number; b: number },
  sentSoFar: number,
) {
  await page.getByRole("button", { name: phase, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Which room or work item?" })).toBeFocused();
  if ("scopeItem" in target) await page.getByRole("button", { name: `Take photos of: ${target.scopeItem}` }).click();
  else await page.getByRole("button", { name: target.room, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Take photos" })).toBeFocused();
  await page.getByTestId("camera-input").setInputFiles({ name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: await cameraJpeg(color) });
  await expect(page.getByRole("img", { name: "Photo 1 ready to upload" })).toBeVisible();
  await page.getByRole("button", { name: "Upload 1 photo" }).click();
  await expect(page.getByText(/1 photo saved on this phone/)).toBeVisible();
  await expect(page.getByTestId("upload-status")).toContainText(`All photos uploaded (${sentSoFar} this visit)`, { timeout: 60_000 });
  // Back to the start of the flow for the next photo.
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Back" }).click();
}

test("crew take photos on a phone; they are compressed, queued, scanned and stored without EXIF", async ({ page }) => {
  const llc = seedDeal("llc");
  const started = new Date().toISOString();
  await signIn(page, seedUser("crew"));
  const responses = await capture(page, async () => {
    await page.goto("/crew");
    await page.getByRole("link", { name: llc.address }).click();
    await expect(page.getByRole("heading", { name: "What stage is this?" })).toBeVisible();
    await expectNoA11yViolations(page);
    await takePhoto(page, "Before", { scopeItem: "Replace cabinets and counters" }, { r: 180, g: 120, b: 60 }, 1);
    await takePhoto(page, "After", { room: "Kitchen" }, { r: 60, g: 160, b: 90 }, 2);
    await takePhoto(page, "During", { room: "Bathroom" }, { r: 90, g: 90, b: 200 }, 3);
  });
  expectNoCostsOrInternalData(responses, "crew");
  // No money anywhere on the crew screens.
  await expect(page.locator("body")).not.toContainText("$");

  const admin = serviceClient();
  const { data: photos } = await admin
    .from("photos")
    .select("id, phase, room, scan_status, storage_path, thumb_path, width, height, alt_text, scope_item_id")
    .eq("property_id", llc.propertyId)
    .gte("created_at", started)
    .order("created_at");
  expect(photos?.map((p) => [p.phase, p.room, p.scan_status])).toEqual([
    ["before", "Kitchen", "clean"],
    ["after", "Kitchen", "clean"],
    ["during", "Bathroom", "clean"],
  ]);
  expect(photos![0].scope_item_id).not.toBeNull();
  expect(photos![0].alt_text).toMatch(/Before photo: Kitchen/);
  for (const p of photos!) {
    expect(Math.max(p.width!, p.height!)).toBeLessThanOrEqual(2000);
    const { data: file } = await admin.storage.from("property-photos").download(p.storage_path!);
    const meta = await sharp(Buffer.from(await file!.arrayBuffer())).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif, `${p.id} carries no EXIF`).toBeUndefined();
    expect(Buffer.from(await file!.arrayBuffer()).toString("latin1")).not.toContain("E2EPhone");
  }
  // The quarantine copies are gone.
  const { data: leftovers } = await admin.storage.from("quarantine").list(`photos/${photos![0].storage_path!.split("/")[0]}`);
  expect(leftovers?.filter((o) => photos!.some((p) => p.id === o.name)) ?? []).toEqual([]);
});

test("crew mark a work item done; the investor sees it done", async ({ page }) => {
  const llc = seedDeal("llc");
  const admin = serviceClient();
  await admin.from("scope_items").update({ status: "planned" }).eq("deal_id", llc.id).eq("description", "New vanity, toilet and fixtures");
  await signIn(page, seedUser("crew"));
  await page.goto("/crew");
  await page.getByRole("link", { name: llc.address }).click();
  await page.getByRole("button", { name: "During", exact: true }).click();
  await page.getByRole("button", { name: "Mark done: New vanity, toilet and fixtures" }).click();
  await expect(page.getByText("Marked done.")).toBeVisible();
  const { data } = await admin.from("scope_items").select("status, completed_at").eq("deal_id", llc.id).eq("description", "New vanity, toilet and fixtures").single();
  expect(data?.status).toBe("done");
  expect(data?.completed_at).not.toBeNull();
});

test("crew get a 404 on an expired property and a 403 on documents and financials", async ({ page }) => {
  await signIn(page, seedUser("crew"));
  // The individual's property: the crew assignment there expired yesterday.
  const expired = await page.goto(`/crew/properties/${seedDeal("individual").propertyId}`);
  expect(expired?.status()).toBe(404);
  await page.goto("/crew");
  await expect(page.getByRole("link", { name: seedDeal("individual").address })).toHaveCount(0);

  for (const path of [
    "/api/documents/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11/download",
    "/api/financials",
    `/api/financials/deals/${seedDeal("llc").id}`,
  ]) {
    const res = await page.request.get(path, { maxRedirects: 0 });
    expect(res.status(), `crew GET ${path}`).toBe(403);
  }
  const room = await page.goto(`/deals/${seedDeal("llc").id}`);
  expect(room?.status()).toBe(404);
});

/** The crew member's live assignment on the LLC property, to expire it and put it back. */
async function llcCrewAssignment() {
  const { data } = await serviceClient()
    .from("deal_assignments")
    .select("id, access_expires_at")
    .eq("deal_id", seedDeal("llc").id)
    .eq("profile_id", seedUser("crew").userId)
    .eq("role", "crew")
    .is("ended_at", null)
    .single();
  return data!;
}

test("a photo queued before access ended is refused when it retries after", async ({ page, context }) => {
  const llc = seedDeal("llc");
  const admin = serviceClient();
  const assignment = await llcCrewAssignment();
  const started = new Date().toISOString();
  await signIn(page, seedUser("crew"));
  await page.goto(`/crew/properties/${llc.propertyId}`);
  // The signal drops between saving the photo row and sending its bytes.
  await page.route("**/storage/v1/object/upload/sign/**", (route) => route.abort("internetdisconnected"));
  await page.getByRole("button", { name: "Before", exact: true }).click();
  await page.getByRole("button", { name: "Kitchen", exact: true }).click();
  await page.getByTestId("camera-input").setInputFiles({ name: "IMG_0002.jpg", mimeType: "image/jpeg", buffer: await cameraJpeg({ r: 10, g: 20, b: 30 }) });
  await page.getByRole("button", { name: "Upload 1 photo" }).click();
  await expect(page.getByTestId("upload-status")).toContainText("1 photo waiting to upload");
  let photoId = "";
  await expect
    .poll(async () => {
      const { data } = await admin.from("photos").select("id, scan_status").eq("property_id", llc.propertyId).eq("uploaded_by", seedUser("crew").userId).gte("created_at", started);
      photoId = data?.[0]?.id ?? "";
      return data?.map((p) => p.scan_status);
    })
    .toEqual(["pending"]);

  try {
    // Access ends while the photo waits on the phone.
    await admin.from("deal_assignments").update({ access_expires_at: new Date(Date.now() - 60_000).toISOString() }).eq("id", assignment.id);
    await page.unroute("**/storage/v1/object/upload/sign/**");
    await context.setOffline(false);
    // The queue resumes on the next crew page it can load.
    await page.goto("/crew");
    const failed = page.getByRole("alert").filter({ hasText: "couldn't be uploaded" });
    await expect(failed).toContainText("You can no longer upload to this property", { timeout: 30_000 });
    const { data: refused } = await admin.from("photos").select("scan_status, storage_path, quarantine_path").eq("id", photoId).single();
    expect(refused).toEqual({ scan_status: "rejected", storage_path: null, quarantine_path: null });
    // The crew member clears it from the phone.
    await failed.getByRole("button", { name: /Remove from this phone/ }).click();
    await expect(failed).toHaveCount(0);
  } finally {
    await admin.from("deal_assignments").update({ access_expires_at: assignment.access_expires_at }).eq("id", assignment.id);
  }
});

test("the rescan job refuses bytes that reached quarantine after access ended", async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  test.skip(!secret, "CRON_SECRET is not set for this run");
  const admin = serviceClient();
  // The individual's property: the crew assignment there expired yesterday. A row made while it was
  // live (dated 10 minutes ago so the job picks it up), whose bytes arrive only now.
  const property = seedDeal("individual").propertyId;
  const { data: prop } = await admin.from("properties").select("org_id").eq("id", property).single();
  const id = crypto.randomUUID();
  const quarantinePath = `photos/${prop!.org_id}/${id}`;
  const { error } = await admin.from("photos").insert({
    id,
    org_id: prop!.org_id,
    property_id: property,
    phase: "after",
    room: "Kitchen",
    alt_text: "",
    source: "crew",
    uploaded_by: seedUser("crew").userId,
    scan_status: "pending",
    quarantine_path: quarantinePath,
    created_at: new Date(Date.now() - 10 * 60_000).toISOString(),
  });
  expect(error).toBeNull();
  const upload = await admin.storage.from("quarantine").upload(quarantinePath, await cameraJpeg({ r: 200, g: 10, b: 10 }), { contentType: "image/jpeg" });
  expect(upload.error).toBeNull();

  const res = await request.get("/api/cron/rescan-documents", { headers: { Authorization: `Bearer ${secret}` } });
  expect(res.status()).toBe(200);

  const { data: photo } = await admin.from("photos").select("scan_status, storage_path, quarantine_path").eq("id", id).single();
  expect(photo).toEqual({ scan_status: "rejected", storage_path: null, quarantine_path: null });
  const { data: leftover } = await admin.storage.from("quarantine").list(`photos/${prop!.org_id}`, { search: id });
  expect(leftover?.filter((f) => f.name === id) ?? []).toEqual([]);
  const { data: stored } = await admin.storage.from("property-photos").list(`${prop!.org_id}/${property}`, { search: id });
  expect(stored ?? []).toEqual([]);
});

test("admins relabel, choose the cover and pair before and after", async ({ page }) => {
  const llc = seedDeal("llc");
  await signIn(page, seedUser("admin"));
  await page.goto(`/admin/deals/${llc.id}/renovation`);
  await expect(page.getByRole("heading", { name: /Renovation: / })).toBeVisible();
  // Admins do see planned costs.
  await expect(page.getByText("Planned $77,712.34")).toBeVisible();

  const card = page.getByTestId("admin-photo").filter({ hasText: "Bathroom" }).last();
  await card.getByText("Relabel").click();
  await card.getByLabel("Description (alt text)").fill("Bathroom during the remodel, walls opened");
  await card.getByRole("button", { name: "Save label" }).click();
  await expect(card.getByText("Saved.")).toBeVisible();

  const before = page.getByLabel("Before photo");
  const after = page.getByLabel("After photo");
  await before.selectOption({ index: 1 });
  await after.selectOption({ index: 1 });
  await page.getByRole("button", { name: "Pair before and after" }).click();
  await expect(page.getByText("Before and after paired.")).toBeVisible();

  const kitchenAfter = page.getByTestId("admin-photo").filter({ hasText: "After photo: Kitchen" }).last();
  await kitchenAfter.getByRole("button", { name: "Make cover" }).click();
  // The page refreshes: the photo now carries the Cover badge and no "Make cover" button.
  await expect(kitchenAfter.getByText("Cover", { exact: true })).toBeVisible();
  await expect(kitchenAfter.getByRole("button", { name: "Make cover" })).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test("investors see scope, systems and a keyboard-operable gallery, never planned costs", async ({ page }) => {
  const llc = seedDeal("llc");
  await signIn(page, seedUser("llcOwner"));
  const responses = await capture(page, async () => {
    await page.goto("/dashboard");
    // The cover photo the admin chose.
    const cover = page.locator("article img").first();
    await expect(cover).toHaveAttribute("alt", /After photo: Kitchen/);
    await page.goto(`/deals/${llc.id}`);
    await expect(page.getByRole("heading", { name: "Renovation scope" })).toBeVisible();
  });
  expectNoCostsOrInternalData(responses, "investor owner");
  // Nor through the database API: the column itself is refused to the investor's session
  // (supabase/tests/170_scope_items_rls.test.sql); the page shows no dollar amounts for scope.
  const scope = page.getByRole("region", { name: "Renovation scope" });
  await expect(page.getByText("Replace cabinets and counters")).toBeVisible();
  await expect(page.getByText("Cabinets · 1-year warranty")).toBeVisible();
  await expect(scope).not.toContainText("$");

  // Systems table.
  await expect(page.getByRole("rowheader", { name: "Roof" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Heating and cooling.*Expired/ })).toBeVisible();

  // Gallery tabs, by keyboard.
  const tabs = page.getByRole("tablist", { name: "Photos: before, during or after" });
  await tabs.getByRole("tab", { name: /Before/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: /During/ })).toHaveAttribute("aria-selected", "true");
  await expect(tabs.getByRole("tab", { name: /During/ })).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.getByRole("tab", { name: /After/ })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(tabs.getByRole("tab", { name: /Before/ })).toHaveAttribute("aria-selected", "true");

  // Room filter.
  await page.getByLabel("Room", { exact: true }).selectOption("Bathroom");
  await expect(tabs.getByRole("tab", { name: /Before/ })).toContainText("(0)");
  await tabs.getByRole("tab", { name: /During/ }).click();
  await expect(page.getByRole("tabpanel").getByRole("img", { name: "Bathroom during the remodel, walls opened" }).last()).toBeVisible();
  await page.getByLabel("Room", { exact: true }).selectOption("");

  // Lightbox: opens, moves with the arrow keys, closes with Escape.
  await page.getByRole("tabpanel").getByRole("button").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Before/after slider, by keyboard.
  const slider = page.getByRole("slider", { name: /Before and after comparison/ }).first();
  await expect(slider).toHaveValue("50");
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("51");
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  // Side-by-side fallback.
  await page.getByRole("button", { name: "Show side by side" }).first().click();
  await expect(page.getByRole("button", { name: "Show as slider" }).first()).toHaveAttribute("aria-pressed", "true");

  // Every image has alt text, and the images really load through the permission-checked route.
  const images = page.locator("main img");
  expect(await images.count()).toBeGreaterThan(2);
  for (const img of await images.all()) {
    expect((await img.getAttribute("alt"))?.trim(), "img has alt text").toBeTruthy();
  }
  const firstThumb = page.getByRole("tabpanel").locator("img").first();
  await firstThumb.scrollIntoViewIfNeeded();
  await expect.poll(() => firstThumb.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

  await expectNoA11yViolations(page);
});

test("assigned agents see renovation without planned costs", async ({ page }) => {
  await signIn(page, seedUser("agent"));
  const responses = await capture(page, async () => {
    await page.goto(`/deals/${seedDeal("llc").id}`);
    await expect(page.getByRole("heading", { name: "Renovation scope" })).toBeVisible();
  });
  expectNoCostsOrInternalData(responses, "agent");
});

test("viewers get no renovation section and no photos", async ({ page }) => {
  const admin = serviceClient();
  const { data: photo } = await admin.from("photos").select("id").eq("property_id", seedDeal("llc").propertyId).eq("scan_status", "clean").limit(1).single();
  await signIn(page, seedUser("cpaViewer"));
  const responses = await capture(page, async () => {
    await page.goto(`/deals/${seedDeal("individual").id}`);
    await expect(page.getByRole("heading", { name: "Timeline" })).toBeVisible();
  });
  expectNoCostsOrInternalData(responses, "viewer");
  await expect(page.getByRole("heading", { name: "Renovation" })).toHaveCount(0);
  const res = await page.request.get(`/api/photos/${photo!.id}?size=thumb`, { maxRedirects: 0 });
  expect(res.status()).toBe(404);
});

test("another entity's owner cannot load this property's photos", async ({ page }) => {
  const admin = serviceClient();
  const { data: photo } = await admin.from("photos").select("id").eq("property_id", seedDeal("llc").propertyId).eq("scan_status", "clean").limit(1).single();
  await signIn(page, seedUser("individualOwner"));
  const res = await page.request.get(`/api/photos/${photo!.id}`, { maxRedirects: 0 });
  expect(res.status()).toBe(404);
});
