"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { email, fieldErrors, requestableEntityRole, uuid, type FormState } from "@/lib/validation";

/**
 * An owner asks to add a co-owner or viewer. The row is inserted with the owner's
 * own session: RLS allows only pending co-owner/viewer requests on entities they own.
 * An admin approves before any invitation is sent.
 */
export async function requestMember(entityId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireRole("investor");
  if (!uuid.safeParse(entityId).success) return { message: "Unknown entity." };
  const parsed = z.object({ email, role: requestableEntityRole }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invitations")
    .insert({
      org_id: user.orgId,
      email: parsed.data.email,
      org_role: "investor",
      entity_id: entityId,
      entity_role: parsed.data.role,
      status: "pending_approval",
      requested_by: user.id,
    })
    .select("id")
    .single();
  if (error) {
    return {
      message:
        error.code === "23505"
          ? "There's already an open request or invitation for that email."
          : "Only the entity's owner can ask to add people.",
    };
  }
  await logAudit({
    orgId: user.orgId,
    actorId: user.id,
    action: "invitation.request",
    entity: "invitation",
    entityId: data.id,
    aal: "aal2",
    after: { email: parsed.data.email, entity_id: entityId, entity_role: parsed.data.role },
  });
  revalidatePath("/dashboard");
  return { ok: true, message: `Request sent. An administrator will review it before ${parsed.data.email} is invited.` };
}
