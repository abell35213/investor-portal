import { describe, expect, it } from "vitest";

import {
  beforeAfterPairs,
  filterPhotos,
  groupByRoom,
  phaseCounts,
  photoUrl,
  roomsOf,
  scopeProgress,
  systemWarranty,
  warrantyMonthsLabel,
  type GalleryPhoto,
} from "@/lib/renovation/display";

const photo = (id: string, phase: GalleryPhoto["phase"], room: string | null, extra: Partial<GalleryPhoto> = {}): GalleryPhoto => ({
  id,
  phase,
  room,
  alt_text: `${phase} ${room}`,
  pair_id: null,
  created_at: `2026-12-0${id.length}T10:00:00Z`,
  ...extra,
});

describe("scope", () => {
  it("groups items by room in sort order, rooms in order of first appearance", () => {
    const groups = groupByRoom([
      { room: "Kitchen", sort_order: 2, id: "b" },
      { room: "Bathroom", sort_order: 1, id: "a" },
      { room: "Kitchen", sort_order: 3, id: "c" },
      { room: " ", sort_order: 4, id: "d" },
    ]);
    expect(groups.map((g) => [g.room, g.items.map((i) => i.id)])).toEqual([
      ["Bathroom", ["a"]],
      ["Kitchen", ["b", "c"]],
      ["Whole home", ["d"]],
    ]);
  });

  it("labels warranties in years when whole, months otherwise", () => {
    expect(warrantyMonthsLabel(12)).toBe("1-year warranty");
    expect(warrantyMonthsLabel(120)).toBe("10-year warranty");
    expect(warrantyMonthsLabel(18)).toBe("18-month warranty");
    expect(warrantyMonthsLabel(0)).toBe("No warranty");
    expect(warrantyMonthsLabel(null)).toBe("");
  });

  it("counts progress", () => {
    expect(scopeProgress([{ status: "done" }, { status: "planned" }, { status: "done" }])).toEqual({ done: 2, total: 3 });
  });
});

describe("systems", () => {
  const now = new Date("2026-12-18T15:00:00Z");
  it("shows active, expired and missing warranties", () => {
    expect(systemWarranty("2036-11-30", now)).toEqual({ kind: "active", label: "Until Nov 30, 2036" });
    expect(systemWarranty("2026-12-18", now).kind).toBe("active");
    expect(systemWarranty("2026-12-17", now)).toEqual({ kind: "expired", label: "Expired Dec 17, 2026" });
    expect(systemWarranty(null, now)).toEqual({ kind: "none" });
  });
});

describe("gallery", () => {
  const photos = [
    photo("1", "before", "Kitchen", { pair_id: "p1" }),
    photo("22", "after", "Kitchen", { pair_id: "p1" }),
    photo("333", "during", "Bathroom"),
    photo("4444", "before", "Bathroom", { pair_id: "p2" }), // its after photo is missing
    photo("55555", "after", null),
  ];

  it("lists distinct rooms, sorted", () => {
    expect(roomsOf(photos)).toEqual(["Bathroom", "Kitchen"]);
  });

  it("filters by phase and room", () => {
    expect(filterPhotos(photos, "before", null).map((p) => p.id)).toEqual(["1", "4444"]);
    expect(filterPhotos(photos, "before", "Kitchen").map((p) => p.id)).toEqual(["1"]);
    expect(filterPhotos(photos, "during", "Kitchen")).toEqual([]);
  });

  it("counts photos per phase for the tabs", () => {
    expect(phaseCounts(photos, null)).toEqual({ before: 2, during: 1, after: 2 });
    expect(phaseCounts(photos, "Bathroom")).toEqual({ before: 1, during: 1, after: 0 });
  });

  it("returns only complete before/after pairs, optionally by room", () => {
    expect(beforeAfterPairs(photos).map((p) => [p.before.id, p.after.id])).toEqual([["1", "22"]]);
    expect(beforeAfterPairs(photos, "Bathroom")).toEqual([]);
  });

  it("builds image URLs through the permission-checking route", () => {
    expect(photoUrl("abc")).toBe("/api/photos/abc");
    expect(photoUrl("abc", "thumb")).toBe("/api/photos/abc?size=thumb");
  });
});
