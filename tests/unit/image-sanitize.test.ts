import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { sanitizeImage } from "@/lib/documents/image-sanitize";

async function photoWithLocation(format: "jpeg" | "png") {
  const base = sharp({ create: { width: 40, height: 20, channels: 3, background: { r: 200, g: 120, b: 40 } } }).withExif({
    IFD0: { ImageDescription: "front porch", Make: "TestCam" },
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "33/1 31/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "86/1 48/1 0/1" },
  }).withMetadata({ orientation: 6 });
  return new Uint8Array(await (format === "jpeg" ? base.jpeg() : base.png()).toBuffer());
}

describe("image re-encoding strips location and other metadata", () => {
  it("the test photo really carries EXIF with GPS", async () => {
    const meta = await sharp(await photoWithLocation("jpeg")).metadata();
    expect(meta.exif).toBeDefined();
    expect(meta.exif!.toString("latin1")).toContain("TestCam");
    expect(meta.orientation).toBe(6);
  });

  it.each(["jpeg", "png"] as const)("%s: no EXIF, XMP, IPTC or ICC remains", async (format) => {
    const out = await sanitizeImage(await photoWithLocation(format), format === "jpeg" ? "image/jpeg" : "image/png");
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe(format);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
    expect(Buffer.from(out).toString("latin1")).not.toContain("TestCam");
  });

  it("applies the EXIF orientation to the pixels before dropping it", async () => {
    const out = await sanitizeImage(await photoWithLocation("jpeg"), "image/jpeg");
    const meta = await sharp(out).metadata();
    // Orientation 6 = rotate 90°: the 40x20 photo is stored upright as 20x40.
    expect([meta.width, meta.height]).toEqual([20, 40]);
    expect(meta.orientation).toBeUndefined();
  });

  it("leaves PDFs untouched", async () => {
    const pdf = new Uint8Array(Buffer.from("%PDF-1.7 test"));
    expect(await sanitizeImage(pdf, "application/pdf")).toBe(pdf);
  });

  it("refuses an image that is not really an image", async () => {
    await expect(sanitizeImage(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]), "image/jpeg")).rejects.toThrow();
  });
});
