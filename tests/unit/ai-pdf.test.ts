import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { AiError } from "@/lib/ai/errors";
import { chunkRanges, cutPages, loadPdf } from "@/lib/ai/pdf";

import { makeEncryptedPdf, makePdf } from "./support/pdf";

describe("PDF splitting (requests take at most 100 pages)", () => {
  it("splits 150 pages into 1-100 and 101-150", () => {
    expect(chunkRanges(150)).toEqual([{ start: 1, end: 100 }, { start: 101, end: 150 }]);
  });

  it("keeps 100 pages or fewer in one part", () => {
    expect(chunkRanges(100)).toEqual([{ start: 1, end: 100 }]);
    expect(chunkRanges(1)).toEqual([{ start: 1, end: 1 }]);
  });

  it("cuts a range into its own PDF", async () => {
    const doc = await loadPdf(await makePdf(150));
    expect(doc.getPageCount()).toBe(150);
    const cut = await loadPdf(await cutPages(doc, { start: 101, end: 150 }));
    expect(cut.getPageCount()).toBe(50);
    const section = await loadPdf(await cutPages(doc, { start: 3, end: 5 }));
    expect(section.getPageCount()).toBe(3);
  });

  it("refuses a range outside the document", async () => {
    const doc = await loadPdf(await makePdf(3));
    await expect(cutPages(doc, { start: 2, end: 4 })).rejects.toThrow(AiError);
  });
});

describe("unreadable PDFs fail with a clear code", () => {
  it("a password-protected PDF fails with encrypted_pdf", async () => {
    await expect(loadPdf(await makeEncryptedPdf())).rejects.toMatchObject({ code: "encrypted_pdf" });
  });

  it("bytes that are not a PDF fail with unreadable_pdf", async () => {
    await expect(loadPdf(new Uint8Array([1, 2, 3, 4]))).rejects.toMatchObject({ code: "unreadable_pdf" });
  });
});
