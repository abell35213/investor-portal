/**
 * Re-encodes uploaded JPEG and PNG images so no metadata survives: EXIF (including GPS
 * location), XMP, IPTC and embedded comments are dropped (docs/SPEC.md: "images re-encoded
 * to strip location data"). The pixels are rotated upright first, since the EXIF orientation
 * flag goes away with the rest. Runs on the server only (sharp is a native Node module).
 */
import sharp from "sharp";

import type { AllowedMimeType } from "./file-type";

/** Refuse decompression bombs: about 100 megapixels is far beyond any phone photo or scan. */
const MAX_INPUT_PIXELS = 100_000_000;

export async function sanitizeImage(bytes: Uint8Array, mimeType: AllowedMimeType): Promise<Uint8Array> {
  if (mimeType === "application/pdf") return bytes;
  // sharp drops all metadata unless .keepMetadata()/.withMetadata() is called; we never call them.
  const pipeline = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate();
  const out =
    mimeType === "image/jpeg"
      ? await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer()
      : await pipeline.png({ compressionLevel: 9 }).toBuffer();
  return new Uint8Array(out);
}
