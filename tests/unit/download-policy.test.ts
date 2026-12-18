import { describe, expect, it } from "vitest";

import type { OrgRole } from "@/lib/auth/roles";
import { downloadDecision, SIGNED_URL_TTL_SECONDS, type DownloadCandidate } from "@/lib/documents/download-policy";

const doc = (over: Partial<DownloadCandidate> = {}): DownloadCandidate => ({
  scan_status: "clean",
  storage_path: "org/e/d/doc.pdf",
  storage_bucket: "investor-docs",
  audience: "investor",
  ...over,
});
const ROLES: OrgRole[] = ["admin", "agent", "crew", "investor"];

describe("download decision", () => {
  it("signed links last 60 seconds", () => {
    expect(SIGNED_URL_TTL_SECONDS).toBe(60);
  });

  it("allows a clean, stored investor document", () => {
    expect(downloadDecision(doc(), "investor")).toEqual({ ok: true, bucket: "investor-docs", path: "org/e/d/doc.pdf" });
  });

  it.each(["pending", "infected", "rejected"] as const)("never downloads a %s file, for any role", (scan_status) => {
    for (const role of ROLES) expect(downloadDecision(doc({ scan_status }), role).ok).toBe(false);
  });

  it("never downloads a file without a final path", () => {
    for (const role of ROLES) expect(downloadDecision(doc({ storage_path: null }), role).ok).toBe(false);
  });

  it("internal files download for admins only", () => {
    const internal = doc({ audience: "internal", storage_bucket: "internal-docs" });
    expect(downloadDecision(internal, "admin").ok).toBe(true);
    for (const role of ["agent", "crew", "investor"] as const) expect(downloadDecision(internal, role).ok).toBe(false);
  });

  it("refuses a row whose audience and bucket disagree", () => {
    expect(downloadDecision(doc({ storage_bucket: "internal-docs" }), "investor").ok).toBe(false);
    expect(downloadDecision(doc({ audience: "internal" }), "admin").ok).toBe(false);
  });

  it("crew never download documents", () => {
    expect(downloadDecision(doc(), "crew").ok).toBe(false);
  });

  it("nothing for a missing row", () => {
    expect(downloadDecision(null, "admin").ok).toBe(false);
  });
});
