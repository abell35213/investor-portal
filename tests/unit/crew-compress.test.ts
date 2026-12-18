/**
 * Browser-side compression: the canvas gets the fitted size (at most 2000 px) and is encoded as
 * JPEG at 0.8. Canvas and createImageBitmap are stubbed here; real pixels are covered by the
 * server tests (photo-processing.test.ts) and by Playwright in a real browser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { compressPhoto, UnreadablePhotoError } from "@/lib/crew/compress";

type Encoded = { width: number; height: number; type?: string; quality?: number };

function stubBrowser(source: { width: number; height: number } | "unreadable") {
  const encoded: Encoded[] = [];
  const close = vi.fn();
  const drawn: number[][] = [];
  vi.stubGlobal("createImageBitmap", async (_blob: Blob, opts: { imageOrientation?: string }) => {
    if (source === "unreadable") throw new DOMException("bad", "InvalidStateError");
    expect(opts.imageOrientation).toBe("from-image");
    return { ...source, close };
  });
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { drawImage: (_b: unknown, ...args: number[]) => drawn.push(args) };
      }
      async convertToBlob(opts: { type: string; quality: number }) {
        encoded.push({ width: this.width, height: this.height, ...opts });
        return new Blob(["x".repeat(10)], { type: opts.type });
      }
    },
  );
  return { encoded, close, drawn };
}

afterEach(() => vi.unstubAllGlobals());

describe("compressPhoto", () => {
  it("shrinks a 12-megapixel photo to 2000 px as 80% JPEG", async () => {
    const { encoded, close, drawn } = stubBrowser({ width: 4032, height: 3024 });
    const out = await compressPhoto(new Blob(["raw"]));
    expect([out.width, out.height]).toEqual([2000, 1500]);
    expect(encoded).toEqual([{ width: 2000, height: 1500, type: "image/jpeg", quality: 0.8 }]);
    expect(drawn).toEqual([[0, 0, 2000, 1500]]);
    expect(out.blob.type).toBe("image/jpeg");
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps a small photo's size (still re-encoded, so no EXIF survives)", async () => {
    const { encoded } = stubBrowser({ width: 800, height: 1200 });
    await compressPhoto(new Blob(["raw"]));
    expect(encoded[0]).toMatchObject({ width: 800, height: 1200, type: "image/jpeg" });
  });

  it("explains a photo it can't read", async () => {
    stubBrowser("unreadable");
    await expect(compressPhoto(new Blob(["heic"]))).rejects.toBeInstanceOf(UnreadablePhotoError);
  });
});
