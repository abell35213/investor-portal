/**
 * Server-side photo re-encoding with sharp. Whatever the phone sent (the crew app already
 * compresses, but a request can come from anywhere), the stored photo is:
 *   - rotated upright (the EXIF orientation flag goes away with the rest of the metadata),
 *   - at most PHOTO_MAX_EDGE on its longest side, JPEG at quality 80,
 *   - free of EXIF (GPS location included), XMP, IPTC and ICC comments: sharp writes no
 *     metadata unless keepMetadata()/withMetadata() is called, and we never call them.
 * A THUMB_MAX_EDGE thumbnail is made the same way for the gallery.
 */
import sharp from "sharp";

import { PHOTO_JPEG_QUALITY, PHOTO_MAX_EDGE, THUMB_MAX_EDGE } from "./sizing";

/** Refuse decompression bombs: about 100 megapixels is far beyond any phone photo. */
const MAX_INPUT_PIXELS = 100_000_000;

export type EncodedImage = { bytes: Uint8Array; width: number; height: number };

async function encode(input: Uint8Array, maxEdge: number): Promise<EncodedImage> {
  const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: Math.round(PHOTO_JPEG_QUALITY * 100), mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), width: info.width, height: info.height };
}

/** The stored photo and its thumbnail. Throws when the bytes are not a readable image. */
export async function processPhoto(input: Uint8Array): Promise<{ full: EncodedImage; thumb: EncodedImage }> {
  const full = await encode(input, PHOTO_MAX_EDGE);
  const thumb = await encode(full.bytes, THUMB_MAX_EDGE);
  return { full, thumb };
}
