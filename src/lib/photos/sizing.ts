/**
 * Photo sizes shared by the crew app (compression in the browser) and the server (re-encoding
 * with sharp). docs/SPEC.md Phase 4: about 2000 px at about 80% JPEG, no EXIF.
 */

/** Longest side of a stored photo, in pixels. */
export const PHOTO_MAX_EDGE = 2000;
/** Longest side of a gallery thumbnail, in pixels. */
export const THUMB_MAX_EDGE = 480;
/** JPEG quality, 0 to 1 (the browser's canvas.toBlob takes this form). */
export const PHOTO_JPEG_QUALITY = 0.8;

export const PHOTO_PHASES = ["before", "during", "after"] as const;
export type PhotoPhase = (typeof PHOTO_PHASES)[number];

export const PHASE_LABEL: Record<PhotoPhase, string> = {
  before: "Before",
  during: "During",
  after: "After",
};

/**
 * The size that fits within maxEdge on its longest side, keeping the aspect ratio. Never
 * enlarges, and never returns less than 1 px on either side.
 */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new Error("image dimensions must be positive");
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
