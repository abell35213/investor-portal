/**
 * Shrinks a camera photo on the phone before it is queued: at most 2000 px on its longest side,
 * JPEG at 80%. Drawing onto a canvas and re-encoding keeps only the pixels, so the camera's EXIF
 * (GPS location, device, time) never leaves the phone. The photo is turned upright first
 * (imageOrientation: "from-image"), since the orientation flag goes away with the rest.
 * The server re-encodes again (src/lib/photos/process-image.ts), so this is about upload size
 * on a weak signal, not the only defence.
 */
import { fitWithin, PHOTO_JPEG_QUALITY, PHOTO_MAX_EDGE } from "@/lib/photos/sizing";

export type CompressedPhoto = { blob: Blob; width: number; height: number };

export class UnreadablePhotoError extends Error {
  constructor() {
    super("This photo couldn't be read. Take it with the camera, or choose a JPEG or PNG.");
  }
}

export async function compressPhoto(file: Blob): Promise<CompressedPhoto> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new UnreadablePhotoError();
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, PHOTO_MAX_EDGE);
    let blob: Blob | null;
    if (typeof OffscreenCanvas !== "undefined") {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new UnreadablePhotoError();
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await canvas.convertToBlob({ type: "image/jpeg", quality: PHOTO_JPEG_QUALITY });
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new UnreadablePhotoError();
      ctx.drawImage(bitmap, 0, 0, width, height);
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", PHOTO_JPEG_QUALITY));
    }
    if (!blob || blob.size === 0) throw new UnreadablePhotoError();
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}
