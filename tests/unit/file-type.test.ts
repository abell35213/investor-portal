import { describe, expect, it } from "vitest";

import { checkUpload, cleanFileName, detectFileType, MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(values.flatMap((v) => (typeof v === "string" ? [...Buffer.from(v, "latin1")] : [v])));

const PDF = bytes("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj");
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, "JFIF");
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00);

describe("file type by content (magic bytes)", () => {
  it("accepts PDF, JPEG and PNG", () => {
    expect(detectFileType(PDF)).toBe("application/pdf");
    expect(detectFileType(JPEG)).toBe("image/jpeg");
    expect(detectFileType(PNG)).toBe("image/png");
  });

  it.each([
    ["HTML renamed to .pdf", bytes("<!DOCTYPE html><script>alert(1)</script>")],
    ["SVG", bytes('<svg xmlns="http://www.w3.org/2000/svg">')],
    ["ZIP / DOCX", bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00)],
    ["Windows executable", bytes("MZ", 0x90, 0x00, 0x03)],
    ["GIF", bytes("GIF89a")],
    ["plain text", bytes("hello")],
    ["PDF header after junk (polyglot)", bytes("junk%PDF-1.7")],
    ["truncated PNG signature", bytes(0x89, 0x50, 0x4e, 0x47)],
  ])("refuses %s", (_label, content) => {
    expect(detectFileType(content)).toBeNull();
    expect(checkUpload(content)).toEqual({ ok: false, reason: "unsupported_type" });
  });

  it("refuses an empty file", () => {
    expect(checkUpload(new Uint8Array())).toEqual({ ok: false, reason: "empty" });
  });

  it("accepts exactly 25 MB and refuses one byte more", () => {
    const max = new Uint8Array(MAX_UPLOAD_BYTES);
    max.set(PDF);
    expect(checkUpload(max)).toEqual({ ok: true, mimeType: "application/pdf" });
    const over = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    over.set(PDF);
    expect(checkUpload(over)).toEqual({ ok: false, reason: "too_large" });
  });

  it("cleans file names for display", () => {
    expect(cleanFileName("C:\\Users\\me\\W-9 2026.pdf")).toBe("W-9 2026.pdf");
    expect(cleanFileName("../../etc/passwd")).toBe("passwd");
    expect(cleanFileName("a\u0000b\nc.pdf")).toBe("abc.pdf");
    expect(cleanFileName("")).toBe("document");
    expect(cleanFileName("x".repeat(400)).length).toBe(255);
  });
});
