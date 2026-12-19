/**
 * Pure display helpers for renovation scope, systems and photos. Used by the investor deal room,
 * the crew app and the admin screens. Nothing here knows about costs.
 */
import { formatDate } from "@/lib/deals/metrics";
import { PHOTO_PHASES, type PhotoPhase } from "@/lib/photos/sizing";

export const SCOPE_STATUSES = ["planned", "in_progress", "done"] as const;
export type ScopeStatus = (typeof SCOPE_STATUSES)[number];

export const SCOPE_STATUS_LABEL: Record<ScopeStatus, string> = {
  planned: "Planned",
  in_progress: "In progress",
  done: "Done",
};

export const PROPERTY_SYSTEMS = ["roof", "hvac", "water_heater", "electrical", "plumbing", "appliances", "other"] as const;
export type PropertySystem = (typeof PROPERTY_SYSTEMS)[number];

export const SYSTEM_LABEL: Record<PropertySystem, string> = {
  roof: "Roof",
  hvac: "Heating and cooling (HVAC)",
  water_heater: "Water heater",
  electrical: "Electrical",
  plumbing: "Plumbing",
  appliances: "Appliances",
  other: "Other",
};

/** Rooms offered to crew before any scope exists. They can also type their own. */
export const COMMON_ROOMS = [
  "Exterior",
  "Living room",
  "Kitchen",
  "Dining room",
  "Primary bedroom",
  "Bedroom",
  "Bathroom",
  "Laundry",
  "Garage",
  "Yard",
] as const;

/** Groups items by room, rooms in order of first appearance, items in sort order. */
export function groupByRoom<T extends { room: string | null; sort_order?: number | null }>(
  items: readonly T[],
): { room: string; items: T[] }[] {
  const sorted = [...items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const groups = new Map<string, T[]>();
  for (const item of sorted) {
    const room = item.room?.trim() || "Whole home";
    groups.set(room, [...(groups.get(room) ?? []), item]);
  }
  return [...groups.entries()].map(([room, list]) => ({ room, items: list }));
}

/** "12-month warranty", "1-year warranty", "No warranty", or "" when unknown. */
export function warrantyMonthsLabel(months: number | null | undefined): string {
  if (months === null || months === undefined) return "";
  if (months === 0) return "No warranty";
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years}-year warranty`;
  }
  return `${months}-month warranty`;
}

/** Counts per status, for a summary line ("3 of 8 done"). */
export function scopeProgress(items: readonly { status: ScopeStatus }[]): { done: number; total: number } {
  return { done: items.filter((i) => i.status === "done").length, total: items.length };
}

export type WarrantyState = { kind: "none" } | { kind: "active"; label: string } | { kind: "expired"; label: string };

/** Warranty status of a system on a date (YYYY-MM-DD dates are calendar dates). */
export function systemWarranty(expiresAt: string | null | undefined, now: Date = new Date()): WarrantyState {
  if (!expiresAt) return { kind: "none" };
  const today = now.toISOString().slice(0, 10);
  const date = expiresAt.slice(0, 10);
  if (date < today) return { kind: "expired", label: `Expired ${formatDate(date)}` };
  return { kind: "active", label: `Until ${formatDate(date)}` };
}

export type GalleryPhoto = {
  id: string;
  phase: PhotoPhase;
  room: string | null;
  alt_text: string;
  pair_id: string | null;
  created_at: string;
};

/** Distinct rooms of the photos, sorted, for the room filter. */
export function roomsOf(photos: readonly { room: string | null }[]): string[] {
  return [...new Set(photos.map((p) => p.room?.trim()).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b));
}

/** Photos of one phase, optionally one room, oldest first. */
export function filterPhotos<T extends GalleryPhoto>(photos: readonly T[], phase: PhotoPhase, room: string | null): T[] {
  return photos
    .filter((p) => p.phase === phase && (!room || p.room?.trim() === room))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

/** Number of photos per phase (for the tab labels). */
export function phaseCounts(photos: readonly { phase: PhotoPhase; room: string | null }[], room: string | null): Record<PhotoPhase, number> {
  const counts = Object.fromEntries(PHOTO_PHASES.map((p) => [p, 0])) as Record<PhotoPhase, number>;
  for (const p of photos) if (!room || p.room?.trim() === room) counts[p.phase] += 1;
  return counts;
}

/** Complete before/after pairs (both photos present), optionally of one room. */
export function beforeAfterPairs<T extends GalleryPhoto>(photos: readonly T[], room: string | null = null): { pairId: string; before: T; after: T }[] {
  const byPair = new Map<string, { before?: T; after?: T }>();
  for (const p of photos) {
    if (!p.pair_id || (p.phase !== "before" && p.phase !== "after")) continue;
    const entry = byPair.get(p.pair_id) ?? {};
    entry[p.phase] = p;
    byPair.set(p.pair_id, entry);
  }
  return [...byPair.entries()]
    .filter((e): e is [string, { before: T; after: T }] => !!e[1].before && !!e[1].after)
    .filter(([, e]) => !room || e.before.room?.trim() === room || e.after.room?.trim() === room)
    .map(([pairId, e]) => ({ pairId, before: e.before, after: e.after }))
    .sort((a, b) => a.before.created_at.localeCompare(b.before.created_at));
}

/** URL of a photo through the permission-checking route. */
export function photoUrl(id: string, size: "thumb" | "full" = "full"): string {
  return `/api/photos/${id}${size === "thumb" ? "?size=thumb" : ""}`;
}
