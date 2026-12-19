/**
 * Whether a crew photo's bytes arrived while the uploader still had access to the property.
 *
 * The database stops crew from inserting photo rows once their assignment ends (RLS), but the
 * server finishes uploads with the service role: it reuses a pending row on retry, and the
 * scheduled rescan stores whatever reached quarantine. Both ask this first, so a photo queued
 * before access ended can't be uploaded or stored after it (Phase 4: crew upload only while
 * access_expires_at is in the future). Mirrors private.is_active_crew in the database.
 */

export type CrewAssignmentWindow = {
  created_at: string;
  access_expires_at: string | null;
  ended_at: string | null;
};

export type UploaderState = {
  /** The uploader's profile role and deactivation time. */
  role: string;
  deactivated_at: string | null;
};

export function arrivedWhileAssigned(
  assignments: readonly CrewAssignmentWindow[],
  uploader: UploaderState | null,
  arrivedAt: string | Date,
): boolean {
  const at = typeof arrivedAt === "string" ? Date.parse(arrivedAt) : arrivedAt.getTime();
  if (!Number.isFinite(at) || !uploader || uploader.role !== "crew") return false;
  if (uploader.deactivated_at && Date.parse(uploader.deactivated_at) <= at) return false;
  return assignments.some(
    (a) =>
      Date.parse(a.created_at) <= at &&
      a.access_expires_at !== null &&
      at < Date.parse(a.access_expires_at) &&
      (a.ended_at === null || at < Date.parse(a.ended_at)),
  );
}
