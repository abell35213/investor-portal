import { expect, test, type Browser, type Page } from "@playwright/test";

import { expectNoA11yViolations, lastEmailTo, seedDeal, seedUser, serviceClient, signIn, type SeedKey } from "./support";

/**
 * Phase 3 checks (docs/SPEC.md): internal documents are unreachable for every investor role;
 * unscanned or infected files never download; requests, review, the visible switch, 60-second
 * signed links with an audit entry, and the estimated closing statement receipt.
 * Needs the local stack with Storage and the scan worker (scan-worker/docker-compose.yml).
 */

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
/** The EICAR test string inside a real PDF stream: passes the type check, fails the virus scan. */
const EICAR_PDF = Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Length 68 >>\nstream\n${EICAR}\nendstream\nendobj\n%%EOF\n`);
/** An HTML page named .pdf. */
const FAKE_PDF = Buffer.from("<!DOCTYPE html><html><body><script>alert(1)</script></body></html>");

const run = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function as(browser: Browser, key: SeedKey): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, seedUser(key));
  return page;
}

async function uploadInto(page: Page, scope: ReturnType<Page["locator"]>, label: string, file: { name: string; buffer: Buffer; mimeType?: string }) {
  await scope.getByLabel(label).setInputFiles({ name: file.name, mimeType: file.mimeType ?? "application/pdf", buffer: file.buffer });
  await scope.getByRole("button", { name: "Upload", exact: true }).click();
}

/** A request created the way an admin would, for setup. */
async function createRequest(docType: string, instructions: string, dealId: string | null = null) {
  const db = serviceClient();
  const { data: entity } = await db.from("investing_entities").select("id").eq("legal_name", "Magnolia Holdings LLC").single();
  const { data, error } = await db
    .from("document_requests")
    .insert({
      org_id: "00000000-0000-4000-8000-000000000001",
      entity_id: entity!.id,
      deal_id: dealId,
      doc_type: docType,
      instructions,
      requested_by: seedUser("admin").userId,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

async function documentByName(fileName: string) {
  const { data } = await serviceClient()
    .from("documents")
    .select("id, scan_status, storage_bucket, storage_path, audience, visible_to_investor, version")
    .eq("file_name", fileName)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  return data!;
}

const download = (page: Page, id: string) => page.request.get(`/api/documents/${id}/download`, { maxRedirects: 0 });

test("an admin requests a document, the owner uploads it, the admin rejects with a reason and then approves", async ({ browser }) => {
  const tag = `E2E pre-approval ${run()}`;
  const admin = await as(browser, "admin");
  await admin.goto("/admin/requests");
  const form = admin.locator("form").filter({ has: admin.getByLabel("Investing entity") });
  await form.getByLabel("Investing entity").selectOption({ label: "Magnolia Holdings LLC" });
  await form.getByLabel("Document").selectOption({ label: "Pre-approval letter" });
  await form.getByLabel("Instructions (optional)").fill(tag);
  await form.getByRole("button", { name: "Request document" }).click();
  await expect(form.getByRole("status")).toContainText("Requested Pre-approval letter");
  const owner = seedUser("llcOwner");
  expect(lastEmailTo(owner.email).subject).toBe("Document needed: Pre-approval letter");

  const investor = await as(browser, "llcOwner");
  await investor.goto("/dashboard");
  await expect(investor.getByText(/Items needed: \d+/)).toBeVisible();
  const item = investor.getByRole("listitem").filter({ hasText: tag });
  await uploadInto(investor, item, "Upload Pre-approval letter", { name: `preapproval-${run()}.pdf`, buffer: PDF });
  // Once the file is scanned clean the request moves to review (the upload form goes away).
  await expect(item).toContainText("Waiting for review", { timeout: 30_000 });
  await investor.reload();
  await expect(investor.getByRole("listitem").filter({ hasText: tag })).toContainText("Waiting for review");

  await admin.goto("/admin/requests");
  const review = admin.getByRole("listitem").filter({ hasText: tag });
  await review.getByText("Reject with a reason").click();
  await review.getByLabel("Reason").selectOption({ label: "Hard to read" });
  await review.getByLabel("What should the investor fix?").fill("Page 2 is blurry; please rescan it.");
  await review.getByRole("button", { name: "Reject", exact: true }).click();
  // Reviewed requests leave the review list.
  await expect(review).toHaveCount(0);
  expect(lastEmailTo(owner.email).subject).toBe("Please upload Pre-approval letter again");

  await investor.reload();
  const rejected = investor.getByRole("listitem").filter({ hasText: tag });
  await expect(rejected).toContainText("Not accepted (hard to read): Page 2 is blurry; please rescan it.");
  await uploadInto(investor, rejected, "Upload Pre-approval letter", { name: `preapproval-v2-${run()}.pdf`, buffer: PDF });
  await expect(rejected).toContainText("Waiting for review", { timeout: 30_000 });

  await admin.goto("/admin/requests");
  const again = admin.getByRole("listitem").filter({ hasText: tag });
  await expect(again).toContainText("version 2");
  await again.getByRole("button", { name: "Approve" }).click();
  await expect(again).toHaveCount(0);
  expect(lastEmailTo(owner.email).subject).toBe("Approved: Pre-approval letter");
  await expectNoA11yViolations(admin);
});

test("the upload pipeline refuses fake and oversized files and blocks infected ones; neither ever downloads", async ({ browser }) => {
  const tag = `E2E insurance ${run()}`;
  await createRequest("insurance", tag, seedDeal("llc").id);
  const investor = await as(browser, "llcOwner");
  await investor.goto("/dashboard");
  const item = () => investor.getByRole("listitem").filter({ hasText: tag });

  // Content type is checked by magic bytes on the server, whatever the name and declared type.
  const fakeName = `fake-${run()}.pdf`;
  await uploadInto(investor, item(), "Upload Insurance", { name: fakeName, buffer: FAKE_PDF });
  await expect(item().getByRole("alert")).toContainText("Upload a PDF, JPEG or PNG");
  expect((await documentByName(fakeName)).scan_status).toBe("rejected");

  // Over 25 MB never leaves the browser.
  await uploadInto(investor, item(), "Upload Insurance", { name: `big-${run()}.pdf`, buffer: Buffer.concat([PDF, Buffer.alloc(25 * 1024 * 1024)]) });
  await expect(item().getByRole("alert")).toContainText("larger than 25 MB");

  // The EICAR test file passes the type check and is blocked by the virus scan.
  const infectedName = `eicar-${run()}.pdf`;
  await uploadInto(investor, item(), "Upload Insurance", { name: infectedName, buffer: EICAR_PDF });
  await expect(item().getByRole("alert")).toContainText("virus scan flagged it");
  const infected = await documentByName(infectedName);
  expect(infected.scan_status).toBe("infected");
  expect(infected.storage_path).toBeNull();
  const { data: scans } = await serviceClient().from("file_scans").select("result, signature").eq("document_id", infected.id);
  expect(scans).toEqual([expect.objectContaining({ result: "infected" })]);

  // Neither file downloads, for the uploader or an admin.
  const admin = await as(browser, "admin");
  for (const page of [investor, admin]) {
    for (const id of [infected.id, (await documentByName(fakeName)).id]) {
      expect((await download(page, id)).status()).toBe(404);
    }
  }
  // The request is still waiting for a good file.
  await investor.reload();
  await expect(item()).toContainText("Needed");
});

test("internal documents are unreachable for every investor role", async ({ browser }) => {
  const fileName = `acquisition-statement-${run()}.pdf`;
  const deal = seedDeal("llc");
  const admin = await as(browser, "admin");
  await admin.goto(`/admin/deals/${deal.id}`);
  const upload = admin.getByRole("region", { name: "Upload a document" });
  await upload.getByLabel("Document type").selectOption({ label: "Closing statement" });
  await upload.getByLabel("Who it's for").selectOption({ label: "Internal (company only)" });
  await uploadInto(admin, upload, "Upload a file", { name: fileName, buffer: PDF });
  await expect(upload.getByRole("status")).toContainText("Uploaded");

  const doc = await documentByName(fileName);
  expect(doc).toMatchObject({ scan_status: "clean", audience: "internal", storage_bucket: "internal-docs", visible_to_investor: false });
  // The admin can download it.
  expect((await download(admin, doc.id)).status()).toBe(302);

  for (const key of ["llcOwner", "llcCoOwner", "cpaViewer", "individualOwner"] as const) {
    const page = await as(browser, key);
    const res = await download(page, doc.id);
    expect(res.status(), `${key}: internal download`).toBe(404);
    expect(await res.text()).not.toContain("token=");
    if (key === "llcOwner" || key === "llcCoOwner") {
      await page.goto(`/deals/${deal.id}`);
      await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
      await expect(page.getByText(fileName)).toHaveCount(0);
    }
    await page.context().close();
  }
  // The visible switch is never offered for an internal file, and the database refuses it anyway.
  await admin.reload();
  await expect(admin.getByRole("listitem").filter({ hasText: fileName }).getByRole("button", { name: /visible to investor/ })).toHaveCount(0);
});

test("the visible switch reveals a document; downloads are 60-second signed links and every one is audited", async ({ browser }) => {
  const fileName = `appraisal-${run()}.pdf`;
  const deal = seedDeal("llc");
  const admin = await as(browser, "admin");
  await admin.goto(`/admin/deals/${deal.id}`);
  const upload = admin.getByRole("region", { name: "Upload a document" });
  await upload.getByLabel("Document type").selectOption({ label: "Appraisal" });
  await uploadInto(admin, upload, "Upload a file", { name: fileName, buffer: PDF });
  await expect(upload.getByRole("status")).toContainText("Uploaded");
  const doc = await documentByName(fileName);

  const investor = await as(browser, "llcOwner");
  await investor.goto(`/deals/${deal.id}`);
  await expect(investor.getByText(fileName)).toHaveCount(0);
  expect((await download(investor, doc.id)).status()).toBe(404);

  await admin.reload();
  const row = admin.getByRole("listitem").filter({ hasText: fileName });
  await row.getByRole("button", { name: "Make visible to investor" }).click();
  await expect(row.getByRole("status")).toContainText("Now visible to the investor");

  await investor.reload();
  await expect(investor.getByRole("link", { name: new RegExp(fileName) })).toBeVisible();
  const res = await download(investor, doc.id);
  expect(res.status()).toBe(302);
  expect(res.headers()["cache-control"]).toContain("no-store");
  expect(res.headers()["referrer-policy"]).toBe("no-referrer");
  const location = new URL(res.headers()["location"]);
  const token = location.searchParams.get("token")!;
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
  expect(claims.exp - claims.iat).toBeLessThanOrEqual(60);
  const file = await investor.request.get(location.toString());
  expect(file.status()).toBe(200);
  expect((await file.body()).subarray(0, 5).toString()).toBe("%PDF-");

  const { data: audit } = await serviceClient()
    .from("audit_log")
    .select("action, actor_id, after")
    .eq("entity_id", doc.id)
    .eq("action", "document.download")
    .order("created_at", { ascending: false })
    .limit(1);
  expect(audit?.[0]).toMatchObject({ actor_id: seedUser("llcOwner").userId, after: expect.objectContaining({ expires_in: 60 }) });
});

test("the owner signs a receipt for the estimated closing statement", async ({ browser }) => {
  const fileName = `estimated-closing-${run()}.pdf`;
  const deal = seedDeal("llc");
  const admin = await as(browser, "admin");
  await admin.goto(`/admin/deals/${deal.id}`);
  const upload = admin.getByRole("region", { name: "Upload a document" });
  await upload.getByLabel("Document type").selectOption({ label: "Estimated closing statement" });
  await uploadInto(admin, upload, "Upload a file", { name: fileName, buffer: PDF });
  await expect(upload.getByRole("status")).toContainText("Uploaded");
  await admin.reload();
  const row = admin.getByRole("listitem").filter({ hasText: fileName });
  await row.getByRole("button", { name: "Make visible to investor" }).click();
  await expect(row.getByRole("status")).toContainText("Now visible");
  const doc = await documentByName(fileName);

  const owner = seedUser("llcOwner");
  const investor = await as(browser, "llcOwner");
  await investor.goto(`/deals/${deal.id}`);
  const card = investor.getByRole("region", { name: "Acknowledge your estimated closing statement" }).filter({ hasText: fileName });
  await card.getByRole("button", { name: "Sign receipt" }).click();
  await expect(card.getByText("Confirm that you received the statement.")).toBeVisible();
  await expect(card.getByText("Type your full name to sign.")).toBeVisible();
  await card.getByRole("checkbox").check();
  await card.getByLabel("Type your full name to sign").fill(owner.fullName);
  await card.getByRole("button", { name: "Sign receipt" }).click();
  // The signing card goes away and a confirmation stays on the deal room.
  await expect(investor.getByText(`You acknowledged receipt of the estimated closing statement (${fileName}, version 1).`)).toBeVisible();
  await expect(card).toHaveCount(0);

  const { data } = await serviceClient()
    .from("acknowledgments")
    .select("disclosure_key, version, signature_name, document_id")
    .eq("user_id", owner.userId)
    .eq("document_id", doc.id);
  expect(data).toEqual([{ disclosure_key: "estimated_closing_statement_receipt", version: 1, signature_name: owner.fullName, document_id: doc.id }]);

  await admin.reload();
  await expect(admin.getByText(`signed “${owner.fullName}” for version 1 of ${fileName}`)).toBeVisible();
});

test("crew get a 403 from the document API", async ({ page }) => {
  await signIn(page, seedUser("crew"));
  const res = await page.request.get("/api/documents/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11/download", { maxRedirects: 0 });
  expect(res.status()).toBe(403);
});
