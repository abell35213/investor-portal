import "server-only";

import { PDFDocument } from "pdf-lib";

import { MAX_PDF_PAGES_PER_REQUEST } from "./config";
import { AiError, isEncryptedPdfError } from "./errors";

export type PageRange = { start: number; end: number };

/** Loads a PDF. Password-protected files fail with encrypted_pdf, broken ones with unreadable_pdf. */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false });
  } catch (error) {
    if (isEncryptedPdfError(error)) throw new AiError("encrypted_pdf");
    throw new AiError("unreadable_pdf");
  }
}

/** Splits 1..total into consecutive ranges of at most `size` pages. */
export function chunkRanges(total: number, size = MAX_PDF_PAGES_PER_REQUEST): PageRange[] {
  const ranges: PageRange[] = [];
  for (let start = 1; start <= total; start += size) ranges.push({ start, end: Math.min(total, start + size - 1) });
  return ranges;
}

/** A new PDF holding only pages start..end (1-based, inclusive) of `doc`. */
export async function cutPages(doc: PDFDocument, range: PageRange): Promise<Uint8Array> {
  const total = doc.getPageCount();
  if (range.start < 1 || range.end > total || range.start > range.end) throw new AiError("internal_error");
  if (range.start === 1 && range.end === total) return doc.save();
  const out = await PDFDocument.create();
  const indices = Array.from({ length: range.end - range.start + 1 }, (_, i) => range.start - 1 + i);
  for (const page of await out.copyPages(doc, indices)) out.addPage(page);
  return out.save();
}
