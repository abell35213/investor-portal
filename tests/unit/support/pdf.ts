import { PDFDocument, StandardFonts } from "pdf-lib";

/** A PDF of `pages` pages, each printing "Page N" (synthetic test data). */
export async function makePdf(pages: number, opts: { classicTrailer?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) doc.addPage([300, 300]).drawText(`Page ${i}`, { x: 20, y: 150, size: 12, font });
  return doc.save({ useObjectStreams: !opts.classicTrailer });
}

/** The same PDF marked as encrypted in its trailer, the way a password-protected file is. */
export async function makeEncryptedPdf(): Promise<Uint8Array> {
  const text = Buffer.from(await makePdf(1, { classicTrailer: true })).toString("latin1");
  const marked = text.replace(/trailer\s*<</, (m) => `${m}\n/Encrypt 1 0 R`);
  if (marked === text) throw new Error("no classic trailer to mark");
  return new Uint8Array(Buffer.from(marked, "latin1"));
}
