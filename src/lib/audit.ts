import "server-only";

import { headers } from "next/headers";

import { clientIp, userAgent } from "@/lib/auth/request-meta";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export type AuditEntry = {
  orgId: string;
  /** Who did it: the signed-in user, or null for anonymous/system actions. */
  actorId: string | null;
  /** dotted lower-case verb, e.g. "user.deactivate", "auth.sign_in_failed". */
  action: string;
  entity?: string;
  entityId?: string | null;
  aal?: "aal1" | "aal2" | null;
  before?: Json;
  after?: Json;
};

/**
 * The only way rows get into audit_log. Inserts with the service role (clients
 * have no INSERT grant); the table refuses updates and deletes for every role.
 * IP and user agent come from the current request.
 */
export async function logAudit(entry: AuditEntry): Promise<void> {
  const h = await headers();
  const { error } = await createAdminClient()
    .from("audit_log")
    .insert({
      org_id: entry.orgId,
      actor_id: entry.actorId,
      action: entry.action,
      entity: entry.entity ?? null,
      entity_id: entry.entityId ?? null,
      ip: clientIp(h),
      user_agent: userAgent(h),
      aal: entry.aal ?? null,
      before: entry.before ?? null,
      after: entry.after ?? null,
    });
  if (error) {
    // An action that can't be audited must not silently succeed.
    throw new Error(`audit log write failed: ${error.message}`);
  }
}
