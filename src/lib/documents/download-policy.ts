/**
 * The download route's own decision, on top of RLS (which already hides rows a user may not
 * read) and the storage read policy (which refuses to sign a URL for an object the user may
 * not read). A file downloads only when it was scanned clean and stored at its final path;
 * pending, infected and refused files never download, for any role.
 */
import type { OrgRole } from "@/lib/auth/roles";

import type { DocumentAudience, ScanStatus } from "./types";

/** Signed links last 60 seconds (docs/SPEC.md). */
export const SIGNED_URL_TTL_SECONDS = 60;

export type DownloadCandidate = {
  scan_status: ScanStatus;
  storage_path: string | null;
  storage_bucket: string;
  audience: DocumentAudience;
};

export type DownloadDecision = { ok: true; bucket: string; path: string } | { ok: false };

export function downloadDecision(doc: DownloadCandidate | null, role: OrgRole): DownloadDecision {
  if (!doc) return { ok: false };
  if (doc.scan_status !== "clean" || !doc.storage_path) return { ok: false };
  if (role === "crew") return { ok: false };
  // Internal files are admin-only, wherever the row came from.
  const internal = doc.audience === "internal" || doc.storage_bucket === "internal-docs";
  if (internal && role !== "admin") return { ok: false };
  if (internal !== (doc.storage_bucket === "internal-docs" && doc.audience === "internal")) return { ok: false };
  return { ok: true, bucket: doc.storage_bucket, path: doc.storage_path };
}
