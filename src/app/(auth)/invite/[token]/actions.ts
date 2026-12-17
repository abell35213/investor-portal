"use server";

import "server-only";

import { redirect } from "next/navigation";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/current-user";
import { homeFor } from "@/lib/auth/roles";
import { ensureDeviceId, findProfileByEmail } from "@/lib/server/accounts";
import {
  addMembershipFromInvitation,
  claimInvitation,
  findOpenInvitation,
  releaseInvitation,
} from "@/lib/server/invitations";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, fullName, newPassword, optionalPhone, type FormState } from "@/lib/validation";

const GONE = "This invitation has expired or was already used. Ask your account manager for a new one.";

const newAccount = z
  .object({ fullName, phone: optionalPhone, password: newPassword, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "The passwords don't match." });

/** New person: create the account from the invitation, then go set up two-factor. */
export async function acceptAsNewUser(token: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = newAccount.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const invite = await findOpenInvitation(token);
  if (!invite) return { message: GONE };
  if (await findProfileByEmail(invite.email)) return { message: "An account already exists for this email. Sign in to accept." };
  if (!(await claimInvitation(invite.id, null))) return { message: GONE };

  const admin = createAdminClient();
  // Role and organization go in app_metadata (server-only); the profile trigger reads only that.
  const { data: created, error } = await admin.auth.admin.createUser({
    email: invite.email,
    password: parsed.data.password,
    email_confirm: true,
    app_metadata: {
      org_id: invite.org_id,
      role: invite.org_role,
      full_name: parsed.data.fullName,
      phone: parsed.data.phone,
    },
  });
  if (error || !created.user) {
    await releaseInvitation(invite.id);
    const weak = error?.code === "weak_password";
    return weak
      ? { errors: { password: "Choose a stronger password: at least 12 characters with upper, lower and a number." } }
      : { message: "We couldn't create your account. Please try again." };
  }
  const userId = created.user.id;

  await admin.from("invitations").update({ accepted_user_id: userId }).eq("id", invite.id);
  await addMembershipFromInvitation(invite, userId);
  await logAudit({
    orgId: invite.org_id,
    actorId: userId,
    action: "invitation.accept",
    entity: "invitation",
    entityId: invite.id,
    aal: null,
    after: { user_id: userId, org_role: invite.org_role, entity_id: invite.entity_id, entity_role: invite.entity_role },
  });

  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email: invite.email, password: parsed.data.password });
  if (signInError) redirect("/login");
  await ensureDeviceId();
  redirect("/mfa/setup");
}

/** Existing investor, signed in with two-factor: add the new entity access. */
export async function acceptAsExistingUser(token: string): Promise<FormState> {
  const user = await getCurrentUser();
  const invite = await findOpenInvitation(token);
  if (!invite) return { message: GONE };
  if (!user || user.email !== invite.email) return { message: "Sign in as the invited person to accept." };
  if (user.role !== "investor" || invite.org_role !== "investor") {
    return { message: "This invitation can't be added to your account. Ask your account manager." };
  }
  if (!(await claimInvitation(invite.id, user.id))) return { message: GONE };

  await addMembershipFromInvitation(invite, user.id);
  await logAudit({
    orgId: invite.org_id,
    actorId: user.id,
    action: "invitation.accept",
    entity: "invitation",
    entityId: invite.id,
    aal: "aal2",
    after: { user_id: user.id, entity_id: invite.entity_id, entity_role: invite.entity_role },
  });
  redirect(homeFor(user.role));
}
