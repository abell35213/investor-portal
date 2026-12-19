import { readFileSync } from "node:fs";

import { expect, test, type Browser, type Page, type Response } from "@playwright/test";

import { expectNoA11yViolations, seedDeal, seedUser, serviceClient, signIn, type SeedKey } from "./support";

/**
 * Phase 5 checks (docs/SPEC.md): failed math blocks approval; investors never see an
 * unapproved extraction. No AI call is made: the extraction is recorded the way the pipeline
 * does (service role, public.record_extraction) for a synthetic PDF on the LLC deal.
 */

const ORG = "00000000-0000-4000-8000-000000000001";
/** Distinctive loan amount: $135,792.46. Must never reach an investor before or after approval (no investor UI yet). */
const SENTINEL_LOAN = 13579246;
const SENTINELS = [String(SENTINEL_LOAN), "135,792.46", "135792.46"];

const run = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const f = (value: number | string, page = 1) => ({ value, page });

/** A clean investor closing statement on the LLC deal with one extraction whose buyer side is $100 off. */
async function seedExtraction(): Promise<{ extractionId: string; documentId: string; fileName: string }> {
  const db = serviceClient();
  const deal = seedDeal("llc");
  const { data: dealRow } = await db.from("deals").select("entity_id, contract_price_cents").eq("id", deal.id).single();
  const price = dealRow!.contract_price_cents as number;
  const costs = 512345;
  const earnest = 500000;
  const debits = price + costs;
  const cash = debits - earnest - SENTINEL_LOAN;
  const fileName = `e2e-closing-${run()}.pdf`;

  const { data: doc, error } = await db
    .from("documents")
    .insert({
      org_id: ORG,
      entity_id: dealRow!.entity_id,
      deal_id: deal.id,
      doc_type: "closing_statement",
      audience: "investor",
      source: "admin",
      file_name: fileName,
      mime_type: "application/pdf",
      size_bytes: 1000,
      uploaded_by: seedUser("admin").userId,
    })
    .select("id, entity_id")
    .single();
  if (error) throw new Error(error.message);
  const path = `${ORG}/${doc.entity_id}/${deal.id}/${doc.id}.pdf`;
  const bytes = readFileSync("evals/documents/synthetic-alta.pdf");
  const up = await db.storage.from("investor-docs").upload(path, bytes, { contentType: "application/pdf" });
  if (up.error) throw new Error(up.error.message);
  const clean = await db
    .from("documents")
    .update({ scan_status: "clean", storage_path: path, sha256: "a".repeat(64), size_bytes: bytes.length })
    .eq("id", doc.id);
  if (clean.error) throw new Error(clean.error.message);

  const fields = {
    contract_price: f(price),
    loan_amount: f(SENTINEL_LOAN),
    cash_to_close: f(cash, 2),
    total_closing_costs: f(costs),
    earnest_money_credit: f(earnest),
    seller_credits: null,
    prorations: null,
    closing_date: f("2027-02-26"),
    lender: f("Sample Lending LLC"),
    title_company: f("Example Title Company"),
    buyer_total_debits: f(debits + 10000, 2), // $100 more than the credits: the check fails
    buyer_total_credits: f(debits, 2),
    seller_total_debits: f(price, 2),
    seller_total_credits: f(price, 2),
  };
  const { data: id, error: rpcError } = await db.rpc("record_extraction", {
    p_document_id: doc.id,
    p_doc_type_detected: "alta_settlement",
    p_page_start: 1,
    p_page_end: 2,
    p_schema_version: "settlement.v1",
    p_model_id: "e2e-model",
    p_classifier_model_id: "e2e-classifier",
    p_fields: fields,
    p_flags: [],
    p_rent_schedule_detected: false,
  });
  if (rpcError) throw new Error(rpcError.message);
  // As the job runner would once it finishes; keeps the queue empty.
  await db.from("documents").update({ extraction_status: "extracted" }).eq("id", doc.id);
  return { extractionId: id as string, documentId: doc.id, fileName };
}

async function as(browser: Browser, key: SeedKey): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, seedUser(key));
  return page;
}

/** Text of every same-origin HTML, RSC and JSON response while `fn` runs. */
async function capture(page: Page, fn: () => Promise<void>): Promise<{ url: string; body: string }[]> {
  const pending: Promise<{ url: string; body: string }>[] = [];
  const onResponse = (res: Response) => {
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

async function expectNoSentinel(page: Page, who: string) {
  const deal = seedDeal("llc");
  const responses = await capture(page, async () => {
    await page.goto("/dashboard");
    await page.goto(`/deals/${deal.id}`);
  });
  expect(responses.length, `${who}: responses were captured`).toBeGreaterThan(0);
  for (const { url, body } of responses) {
    for (const s of SENTINELS) expect(body.includes(s), `${who}: ${url} contains the unapproved value ${s}`).toBe(false);
  }
  const res = await page.request.get("/admin/extractions");
  expect(res.status(), `${who}: /admin/extractions`).toBe(404);
}

test("a failing check blocks approval until the field is corrected; investors never see the extraction", async ({ browser }) => {
  test.setTimeout(120_000);
  const { extractionId, fileName } = await seedExtraction();

  // Investors (owner, co-owner and a viewer of another entity) see none of it.
  for (const key of ["llcOwner", "llcCoOwner", "cpaViewer"] as const) {
    const page = await as(browser, key);
    await expectNoSentinel(page, key);
    await page.context().close();
  }

  const admin = await as(browser, "admin");
  await admin.goto("/admin/extractions");
  await admin.getByRole("link", { name: new RegExp(fileName) }).click();
  await expect(admin).toHaveURL(new RegExp(`/admin/extractions/${extractionId}$`));
  await expect(admin.getByRole("heading", { name: "ALTA settlement statement" })).toBeVisible();

  // The failed check is listed and its fields are marked invalid; Approve is disabled.
  await expect(admin.getByText("1 check fails.", { exact: false })).toBeVisible();
  const debits = admin.getByLabel("Buyer total debits", { exact: true });
  await expect(debits).toHaveAttribute("aria-invalid", "true");
  await expect(admin.getByLabel("Buyer total credits", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(admin.getByLabel("Contract price", { exact: true })).not.toHaveAttribute("aria-invalid", "true");
  const approve = admin.getByRole("button", { name: "Approve", exact: true });
  await expect(approve).toBeDisabled();
  await expectNoA11yViolations(admin);

  // The database refuses approval even if the button is bypassed.
  const direct = await serviceClient().from("document_extractions").select("status, validation_status").eq("id", extractionId).single();
  expect(direct.data).toEqual({ status: "needs_review", validation_status: "failed" });

  // Correct the field: the checks pass and approval goes through.
  const credits = await admin.getByLabel("Buyer total credits", { exact: true }).inputValue();
  await debits.fill(credits);
  await admin.getByRole("button", { name: "Save and check again" }).click();
  await expect(admin.getByText("Saved. Every check passes.")).toBeVisible();
  await expect(admin.getByLabel("Buyer total debits", { exact: true })).not.toHaveAttribute("aria-invalid", "true");
  await expect(approve).toBeEnabled();
  await approve.click();
  await expect(admin.getByText("These values are now the deal's figures.", { exact: false })).toBeVisible();

  const db = serviceClient();
  const { data: x } = await db.from("document_extractions").select("status, model_fields, fields").eq("id", extractionId).single();
  expect(x!.status).toBe("approved");
  expect((x!.model_fields as Record<string, { value: number }>).buyer_total_debits.value).not.toBe(
    (x!.fields as Record<string, { value: number }>).buyer_total_debits.value,
  );
  const { data: fin } = await db.from("deal_financials").select("loan_amount_cents, settlement_extraction_id").eq("deal_id", seedDeal("llc").id).single();
  expect(fin).toEqual({ loan_amount_cents: SENTINEL_LOAN, settlement_extraction_id: extractionId });
  const { data: audit } = await db.from("audit_log").select("action, after").eq("entity_id", extractionId).order("created_at");
  expect(audit!.map((a) => a.action)).toEqual(["extraction.edit", "extraction.approve"]);
  expect(JSON.stringify(audit)).not.toContain(credits);
  await admin.context().close();
});

for (const key of ["agent", "crew"] as const) {
  test(`${key} cannot open the extraction review`, async ({ browser }) => {
    const page = await as(browser, key);
    expect((await page.request.get("/admin/extractions")).status()).toBe(404);
    await page.context().close();
  });
}

test("the extraction job refuses callers without the cron secret", async ({ request }) => {
  expect((await request.get("/api/cron/extract-documents")).status()).toBe(401);
  expect((await request.get("/api/cron/extract-documents", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
});

test("the extraction job runs the queue with the cron secret", async ({ request }) => {
  const res = await request.get("/api/cron/extract-documents", { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  expect(res.status()).toBe(200);
  expect(Object.keys(await res.json()).sort()).toEqual(["extracted", "failed", "queued"]);
});
