import "server-only";

import { logAudit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Nightly job: records the end of every crew assignment whose access_expires_at has
 * passed, and writes one audit_log row for each. RLS already stopped access at the
 * expiry time; this marks the assignment as finished. Runs with the service role,
 * the only role allowed to call public.end_expired_crew_access().
 */
export async function endExpiredCrewAccess(): Promise<number> {
  const { data, error } = await createAdminClient().rpc("end_expired_crew_access");
  if (error) throw new Error(`ending expired crew access failed: ${error.message}`);
  for (const row of data ?? []) {
    await logAudit({
      orgId: row.org_id,
      actorId: null,
      action: "assignment.crew_access_expired",
      entity: "deal_assignment",
      entityId: row.assignment_id,
      after: { deal_id: row.deal_id, profile_id: row.profile_id, access_expires_at: row.access_expires_at },
    });
  }
  return data?.length ?? 0;
}
