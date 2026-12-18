/**
 * Upload checks by file content, not by name or the browser's claimed type (docs/SPEC.md:
 * "type checked by file content"). Only PDF, JPEG and PNG up to 25 MB are accepted.
 */

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const ALLOWED_MIME_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number];

export const EXTENSION: Record<AllowedMimeType, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((b, i) => bytes[offset + i] === b);
}

/** The file's real type from its first bytes, or null when it is none of the allowed ones. */
export function detectFileType(bytes: Uint8Array): AllowedMimeType | null {
  // "%PDF-": the PDF header must be at the very start (some readers tolerate leading junk,
  // which is exactly what polyglot files abuse, so we don't).
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf";
  // JPEG SOI marker followed by another marker.
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, PNG_SIGNATURE)) return "image/png";
  return null;
}

export function isAllowedMimeType(value: unknown): value is AllowedMimeType {
  return typeof value === "string" && (ALLOWED_MIME_TYPES as readonly string[]).includes(value);
}

export type FileCheck =
  | { ok: true; mimeType: AllowedMimeType }
  | { ok: false; reason: "empty" | "too_large" | "unsupported_type" };

/** Size, then content type. */
export function checkUpload(bytes: Uint8Array): FileCheck {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, reason: "too_large" };
  const mimeType = detectFileType(bytes);
  return mimeType ? { ok: true, mimeType } : { ok: false, reason: "unsupported_type" };
}

export const FILE_CHECK_MESSAGE: Record<Exclude<FileCheck, { ok: true }>["reason"], string> = {
  empty: "That file is empty.",
  too_large: "That file is larger than 25 MB.",
  unsupported_type: "Upload a PDF, JPEG or PNG. Other file types can't be accepted.",
};

/** A safe display name: no path parts or control characters, at most 255 characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return (cleaned || "document").slice(0, 255);
}
