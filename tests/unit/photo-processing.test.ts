/**
 * Phase 4: stored photos are at most 2000 px, about 80% JPEG and carry no EXIF (no GPS), whatever
 * the phone sent. The server re-encodes even though the crew app already compresses.
 */
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { processPhoto } from "@/lib/photos/process-image";
import { fitWithin, PHOTO_JPEG_QUALITY, PHOTO_MAX_EDGE, THUMB_MAX_EDGE } from "@/lib/photos/sizing";

async function phonePhoto(width: number, height: number, format: "jpeg" | "png" = "jpeg", orientation = 1) {
  const base = sharp({ create: { width, height, channels: 3, background: { r: 90, g: 140, b: 200 } } })
    .withExif({
      IFD0: { Make: "TestPhone", Model: "Crew Cam" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "33/1 31/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "86/1 48/1 0/1" },
    })
    .withMetadata({ orientation });
  return new Uint8Array(await (format === "jpeg" ? base.jpeg({ quality: 98 }) : base.png()).toBuffer());
}

describe("fitWithin", () => {
  it("scales the longest side down to the limit and keeps the aspect ratio", () => {
    expect(fitWithin(4032, 3024, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3024, 4032, 2000)).toEqual({ width: 1500, height: 2000 });
    expect(fitWithin(8000, 1000, 2000)).toEqual({ width: 2000, height: 250 });
  });

  it("never enlarges", () => {
    expect(fitWithin(1200, 900, 2000)).toEqual({ width: 1200, height: 900 });
    expect(fitWithin(2000, 2000, 2000)).toEqual({ width: 2000, height: 2000 });
  });

  it("keeps at least one pixel on a very thin image", () => {
    expect(fitWithin(10000, 2, 2000)).toEqual({ width: 2000, height: 1 });
  });

  it("refuses empty dimensions", () => {
    expect(() => fitWithin(0, 100, 2000)).toThrow();
    expect(() => fitWithin(Number.NaN, 100, 2000)).toThrow();
  });

  it("uses the spec's numbers", () => {
    expect(PHOTO_MAX_EDGE).toBe(2000);
    expect(PHOTO_JPEG_QUALITY).toBe(0.8);
  });
});

describe("processPhoto", () => {
  it("the test photo really carries EXIF with GPS", async () => {
    const meta = await sharp(await phonePhoto(64, 48)).metadata();
    expect(meta.exif?.toString("latin1")).toContain("TestPhone");
  });

  it("resizes a 12-megapixel photo to 2000 px and a 480 px thumbnail, as JPEG", async () => {
    const { full, thumb } = await processPhoto(await phonePhoto(4032, 3024));
    expect([full.width, full.height]).toEqual([2000, 1500]);
    expect([thumb.width, thumb.height]).toEqual([THUMB_MAX_EDGE, 360]);
    expect((await sharp(full.bytes).metadata()).format).toBe("jpeg");
    expect((await sharp(thumb.bytes).metadata()).format).toBe("jpeg");
  });

  it("strips EXIF, GPS and every other metadata block from both files", async () => {
    const { full, thumb } = await processPhoto(await phonePhoto(2400, 1800));
    for (const image of [full, thumb]) {
      const meta = await sharp(image.bytes).metadata();
      expect(meta.exif).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.iptc).toBeUndefined();
      expect(Buffer.from(image.bytes).toString("latin1")).not.toContain("TestPhone");
    }
  });

  it("turns the photo upright before dropping the orientation flag", async () => {
    const { full } = await processPhoto(await phonePhoto(3000, 2000, "jpeg", 6));
    const meta = await sharp(full.bytes).metadata();
    expect([meta.width, meta.height]).toEqual([1333, 2000]);
    expect(meta.orientation).toBeUndefined();
  });

  it("accepts a PNG and stores a JPEG", async () => {
    const { full } = await processPhoto(await phonePhoto(800, 600, "png"));
    expect((await sharp(full.bytes).metadata()).format).toBe("jpeg");
    expect([full.width, full.height]).toEqual([800, 600]);
  });

  it("refuses bytes that are not an image", async () => {
    await expect(processPhoto(new TextEncoder().encode("%PDF-1.7 not a photo"))).rejects.toThrow();
  });
});
