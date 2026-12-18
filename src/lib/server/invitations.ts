import "server-only";

import { logAudit } from "@/lib/audit";
import type { EntityRole, OrgRole } from "@/lib/auth/roles";
import { generateToken, hashToken, inviteExpiry, looksLikeToken } from "@/lib/auth/tokens";
import { appUrl, sendEmail } from "@/lib/email/send";
import { inviteEmail } from "@/lib/email/templates";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

type SessionClient = Awaited<ReturnType<typeof createClient>>;

export type OpenInvitation = {
  id: string;
  org_id: string;
  email: string;
  org_role: OrgRole;
  entity_id: string | null;
  entity_role: EntityRole | null;
  entity_name: string | null;
  expires_at: string;
  approved_by: string | null;
  requested_by: string;
};

/**
 * Looks an invitation up by its token (service role: the visitor has no session
 * yet, and token hashes are unreadable through the API). Only sent, unused,
 * unexpired invitations are returned.
 */
export async function findOpenInvitation(token: string): Promise<OpenInvitation | null> {
  if (!looksLikeToken(token)) return null;
  const { data } = await createAdminClient()
    .from("invitations")
    .select("id, org_id, email, org_role, entity_id, entity_role, expires_at, approved_by, requested_by, investing_entities(legal_name)")
    .eq("token_hash", hashToken(token))
    .eq("status", "sent")
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (!data || !data.expires_at) return null;
  return {
    id: data.id,
    org_id: data.org_id,
    email: data.email,
    org_role: data.org_role,
    entity_id: data.entity_id,
    entity_role: data.entity_role,
    entity_name: data.investing_entities?.legal_name ?? null,
    expires_at: data.expires_at,
    approved_by: data.approved_by,
    requested_by: data.requested_by,
  };
}

/**
 * Atomically marks the invitation used. Returns false if another request got
 * there first or it expired in the meantime.
 */
export async function claimInvitation(id: string, userId: string | null): Promise<boolean> {
  const now = new Date().toISOString();
  const { data } = await createAdminClient()
    .from("invitations")
    .update({ status: "accepted", used_at: now, accepted_user_id: userId })
    .eq("id", id)
    .eq("status", "sent")
    .is("used_at", null)
    .gt("expires_at", now)
    .select("id");
  return (data?.length ?? 0) === 1;
}

export async function releaseInvitation(id: string): Promise<void> {
  await createAdminClient()
    .from("invitations")
    .update({ status: "sent", used_at: null, accepted_user_id: null })
    .eq("id", id);
}

/** Adds the accepting investor to the invitation's entity. */
export async function addMembershipFromInvitation(invite: OpenInvitation, userId: string): Promise<void> {
  if (invite.org_role !== "investor" || !invite.entity_id || !invite.entity_role) return;
  const { error } = await createAdminClient()
    .from("entity_members")
    .upsert(
      {
        org_id: invite.org_id,
        entity_id: invite.entity_id,
        user_id: userId,
        role: invite.entity_role,
        invited_by: invite.approved_by ?? invite.requested_by,
        accepted_at: new Date().toISOString(),
      },
      { onConflict: "entity_id,user_id" },
    );
  if (error) throw new Error(`could not add entity membership: ${error.message}`);
}

/**
 * Issues a token, stores its hash, emails the link. Used for a new admin
 * invitation and for approving an owner's request. Runs on the admin's own
 * session client, so RLS confirms they are an admin of this organization.
 */
export async function sendInvitation(
  supabase: SessionClient,
  input:
    | { kind: "new"; orgId: string; email: string; orgRole: OrgRole; entityId: string | null; entityRole: EntityRole | null; actorId: string }
    | { kind: "approve"; invitationId: string; actorId: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const token = generateToken();
  const sentAt = new Date();
  const expiresAt = inviteExpiry(sentAt);
  const tokenFields = {
    status: "sent" as const,
    token_hash: hashToken(token),
    sent_at: sentAt.toISOString(),
    expires_at: expiresAt.toISOString(),
    approved_by: input.actorId,
  };

  let row: { id: string; org_id: string; email: string; org_role: OrgRole; entity_id: string | null; entity_role: EntityRole | null } | null;
  if (input.kind === "new") {
    const { data, error } = await supabase
      .from("invitations")
      .insert({
        org_id: input.orgId,
        email: input.email,
        org_role: input.orgRole,
        entity_id: input.entityId,
        entity_role: input.entityRole,
        requested_by: input.actorId,
        ...tokenFields,
      })
      .select("id, org_id, email, org_role, entity_id, entity_role")
      .single();
    if (error) {
      return { ok: false, message: error.code === "23505" ? "That person already has an open invitation." : "The invitation couldn't be created." };
    }
    row = data;
  } else {
    const { data, error } = await supabase
      .from("invitations")
      .update(tokenFields)
      .eq("id", input.invitationId)
      .eq("status", "pending_approval")
      .select("id, org_id, email, org_role, entity_id, entity_role")
      .maybeSingle();
    if (error || !data) return { ok: false, message: "That request is no longer pending." };
    row = data;
  }

  let entityName: string | null = null;
  if (row.entity_id) {
    const { data: entity } = await supabase.from("investing_entities").select("legal_name").eq("id", row.entity_id).maybeSingle();
    entityName = entity?.legal_name ?? null;
  }

  await logAudit({
    orgId: row.org_id,
    actorId: input.actorId,
    action: input.kind === "new" ? "invitation.send" : "invitation.approve",
    entity: "invitation",
    entityId: row.id,
    aal: "aal2",
    after: { email: row.email, org_role: row.org_role, entity_id: row.entity_id, entity_role: row.entity_role, expires_at: expiresAt.toISOString() },
  });

  await sendEmail(
    inviteEmail({
      to: row.email,
      link: appUrl(`/invite/${token}`),
      orgRole: row.org_role,
      entityName,
      entityRole: row.entity_role,
      expiresAt,
    }),
  );
  return { ok: true };
}
