/**
 * A crew photo is kept only if its bytes reached quarantine while the uploader still had a live
 * assignment on the property (the Codex review finding on PR 7: a photo queued before access
 * ended must not be uploaded or stored after it).
 */
import { describe, expect, it } from "vitest";

import { arrivedWhileAssigned, type CrewAssignmentWindow } from "@/lib/photos/access";

const crew = { role: "crew", deactivated_at: null };
const window = (over: Partial<CrewAssignmentWindow> = {}): CrewAssignmentWindow => ({
  created_at: "2026-12-01T00:00:00Z",
  access_expires_at: "2026-12-20T00:00:00Z",
  ended_at: null,
  ...over,
});

describe("arrivedWhileAssigned", () => {
  it("accepts bytes that arrived during a live assignment", () => {
    expect(arrivedWhileAssigned([window()], crew, "2026-12-10T12:00:00Z")).toBe(true);
  });

  it("refuses bytes that arrived after the assignment expired", () => {
    expect(arrivedWhileAssigned([window()], crew, "2026-12-20T00:00:00Z")).toBe(false);
    expect(arrivedWhileAssigned([window()], crew, "2026-12-21T09:00:00Z")).toBe(false);
  });

  it("refuses bytes that arrived after an admin or the nightly job ended the assignment", () => {
    expect(arrivedWhileAssigned([window({ ended_at: "2026-12-15T00:00:00Z" })], crew, "2026-12-16T00:00:00Z")).toBe(false);
    expect(arrivedWhileAssigned([window({ ended_at: "2026-12-15T00:00:00Z" })], crew, "2026-12-14T23:59:59Z")).toBe(true);
  });

  it("refuses bytes that arrived before the assignment existed", () => {
    expect(arrivedWhileAssigned([window()], crew, "2026-11-30T23:59:59Z")).toBe(false);
  });

  it("accepts when any of several assignments on the property was live", () => {
    const old = window({ created_at: "2026-10-01T00:00:00Z", access_expires_at: "2026-10-31T00:00:00Z" });
    expect(arrivedWhileAssigned([old, window()], crew, "2026-12-10T00:00:00Z")).toBe(true);
    expect(arrivedWhileAssigned([old], crew, "2026-12-10T00:00:00Z")).toBe(false);
  });

  it("refuses with no assignment, no expiry date, or an unreadable time", () => {
    expect(arrivedWhileAssigned([], crew, "2026-12-10T00:00:00Z")).toBe(false);
    expect(arrivedWhileAssigned([window({ access_expires_at: null })], crew, "2026-12-10T00:00:00Z")).toBe(false);
    expect(arrivedWhileAssigned([window()], crew, "not a date")).toBe(false);
  });

  it("refuses when the uploader was deactivated before the bytes arrived, or is no longer crew", () => {
    expect(arrivedWhileAssigned([window()], { role: "crew", deactivated_at: "2026-12-05T00:00:00Z" }, "2026-12-10T00:00:00Z")).toBe(false);
    expect(arrivedWhileAssigned([window()], { role: "crew", deactivated_at: "2026-12-12T00:00:00Z" }, "2026-12-10T00:00:00Z")).toBe(true);
    expect(arrivedWhileAssigned([window()], { role: "investor", deactivated_at: null }, "2026-12-10T00:00:00Z")).toBe(false);
    expect(arrivedWhileAssigned([window()], null, "2026-12-10T00:00:00Z")).toBe(false);
  });
});
