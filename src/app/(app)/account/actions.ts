"use server";

import "server-only";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth/current-user";
import { getAuthProfile, issueRecoveryCodes, revokeAllSessions } from "@/lib/server/accounts";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, fullName, optionalPhone, type FormState } from "@/lib/validation";

/** Name and phone are the only fields a user can change (column grants + RLS). */
export async function updateProfile(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const parsed = z.object({ fullName, phone: optionalPhone }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName, phone: parsed.data.phone })
    .eq("id", user.id);
  if (error) return { message: "Your details couldn't be saved." };
  await logAudit({
    orgId: user.orgId,
    actorId: user.id,
    action: "profile.update",
    entity: "profile",
    entityId: user.id,
    aal: "aal2",
    before: { full_name: user.fullName, phone: user.phone },
    after: { full_name: parsed.data.fullName, phone: parsed.data.phone },
  });
  revalidatePath("/account");
  return { ok: true, message: "Saved." };
}

/** Ends every session of this user, on every device, including this one. */
export async function signOutEverywhere(): Promise<void> {
  const user = await requireUser();
  const supabase = await createClient();
  await logAudit({ orgId: user.orgId, actorId: user.id, action: "auth.sign_out_all", entity: "profile", entityId: user.id, aal: "aal2" });
  await supabase.auth.signOut({ scope: "global" });
  await revokeAllSessions(user.id);
  redirect("/login?reason=signed_out");
}

export type CodesResult = FormState & { codes?: string[] };

export async function regenerateRecoveryCodes(): Promise<CodesResult> {
  const user = await requireUser();
  const profile = await getAuthProfile(user.id);
  if (!profile) return { message: "Unknown account." };
  const codes = await issueRecoveryCodes(profile);
  await logAudit({ orgId: user.orgId, actorId: user.id, action: "mfa.recovery_codes_regenerated", entity: "profile", entityId: user.id, aal: "aal2" });
  return { ok: true, codes };
}
