"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import { deactivateUser, getAuthProfile, resetTwoFactor, revokeAllSessions } from "@/lib/server/accounts";
import { sendInvitation } from "@/lib/server/invitations";
import { createClient } from "@/lib/supabase/server";
import {
  einLast4,
  email,
  entityRole,
  entityType,
  fieldErrors,
  staffRole,
  usState,
  uuid,
  type FormState,
} from "@/lib/validation";

/**
 * Admin actions. Each one re-checks the admin role on the server (requireRole),
 * and table writes go through the admin's own session so RLS checks them again.
 * The service role is used only for Auth operations (ban, factors, sessions).
 */

export async function inviteStaff(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z.object({ email, role: staffRole }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const result = await sendInvitation(supabase, {
    kind: "new",
    orgId: admin.orgId,
    email: parsed.data.email,
    orgRole: parsed.data.role,
    entityId: null,
    entityRole: null,
    actorId: admin.id,
  });
  if (!result.ok) return { message: result.message };
  revalidatePath("/admin/invitations");
  return { ok: true, message: `Invitation sent to ${parsed.data.email}. It expires in 72 hours.` };
}

export async function inviteInvestor(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z.object({ email, entityId: uuid, entityRole }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const result = await sendInvitation(supabase, {
    kind: "new",
    orgId: admin.orgId,
    email: parsed.data.email,
    orgRole: "investor",
    entityId: parsed.data.entityId,
    entityRole: parsed.data.entityRole,
    actorId: admin.id,
  });
  if (!result.ok) return { message: result.message };
  revalidatePath("/admin/invitations");
  return { ok: true, message: `Invitation sent to ${parsed.data.email}. It expires in 72 hours.` };
}

export async function approveRequest(invitationId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(invitationId).success) return { message: "Unknown request." };
  const supabase = await createClient();
  const result = await sendInvitation(supabase, { kind: "approve", invitationId, actorId: admin.id });
  revalidatePath("/admin/invitations");
  return result.ok ? { ok: true, message: "Approved and sent." } : { message: result.message };
}

export async function revokeInvitation(invitationId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(invitationId).success) return { message: "Unknown invitation." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invitations")
    .update({ status: "revoked" })
    .eq("id", invitationId)
    .in("status", ["pending_approval", "sent"])
    .select("id, email, status")
    .maybeSingle();
  if (error || !data) return { message: "That invitation is no longer open." };
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "invitation.revoke", entity: "invitation", entityId: data.id, aal: "aal2", after: { email: data.email } });
  revalidatePath("/admin/invitations");
  return { ok: true, message: "Invitation revoked." };
}

export async function createEntity(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({ type: entityType, legalName: z.string().trim().min(1).max(200), state: usState, einLast4 })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("investing_entities")
    .insert({
      org_id: admin.orgId,
      type: parsed.data.type,
      legal_name: parsed.data.legalName,
      state: parsed.data.state,
      ein_last4: parsed.data.einLast4,
      created_by: admin.id,
    })
    .select("id")
    .single();
  if (error) return { message: "The entity couldn't be created." };
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: "entity.create",
    entity: "investing_entity",
    entityId: data.id,
    aal: "aal2",
    after: { type: parsed.data.type, legal_name: parsed.data.legalName, state: parsed.data.state },
  });
  revalidatePath("/admin/entities");
  return { ok: true, message: `${parsed.data.legalName} created.` };
}

/** Removing a member also ends their sessions at once (docs/SPEC.md). */
export async function removeMember(memberId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(memberId).success) return { message: "Unknown member." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("entity_members")
    .delete()
    .eq("id", memberId)
    .select("id, user_id, entity_id, role")
    .maybeSingle();
  if (error || !data) return { message: "That membership no longer exists." };
  await revokeAllSessions(data.user_id);
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: "entity_member.remove",
    entity: "entity_member",
    entityId: data.id,
    aal: "aal2",
    before: { user_id: data.user_id, entity_id: data.entity_id, role: data.role },
    after: { sessions_revoked: true },
  });
  revalidatePath("/admin", "layout");
  return { ok: true, message: "Member removed and signed out." };
}

export async function deactivate(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(userId).success) return { message: "Unknown user." };
  if (userId === admin.id) return { message: "You can't deactivate your own account." };
  if (formData.get("confirm") !== "yes") return { errors: { confirm: "Confirm that you want to deactivate this user." } };
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 500) || null;

  const profile = await getAuthProfile(userId);
  if (!profile || profile.org_id !== admin.orgId) return { message: "Unknown user." };
  if (profile.deactivated_at) return { message: "This user is already deactivated." };

  await deactivateUser({ profile, actorId: admin.id, reason });
  revalidatePath(`/admin/users/${userId}`);
  return { ok: true, message: `${profile.full_name} is deactivated and signed out everywhere.` };
}

export async function resetMfa(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(userId).success) return { message: "Unknown user." };
  if (formData.get("phoneVerified") !== "yes") {
    return { errors: { phoneVerified: "Confirm that you verified the user's identity by phone." } };
  }
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);
  if (!note) return { errors: { note: "Note how you verified identity (number called, what was confirmed)." } };

  const profile = await getAuthProfile(userId);
  if (!profile || profile.org_id !== admin.orgId) return { message: "Unknown user." };

  await resetTwoFactor({ profile, method: "admin_phone", verifiedBy: admin.id, note, actorAal: "aal2" });
  revalidatePath(`/admin/users/${userId}`);
  return { ok: true, message: `Two-factor reset. ${profile.full_name} was signed out and emailed, and must set up an authenticator again.` };
}
