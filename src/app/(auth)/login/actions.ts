"use server";

import "server-only";

import { redirect } from "next/navigation";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { safeNextPath } from "@/lib/auth/gate";
import { ensureDeviceId, findProfileByEmail, getAuthProfile } from "@/lib/server/accounts";
import { createClient } from "@/lib/supabase/server";
import { email, type FormState } from "@/lib/validation";

const schema = z.object({ email, password: z.string().min(1).max(128), next: z.string().optional() });

// One message for every failure, so the form can't be used to find accounts.
const FAILED = "That email and password don't match an active account.";

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { message: FAILED };
  const { email: address, password, next } = parsed.data;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: address, password });

  if (error || !data.user) {
    const known = await findProfileByEmail(address);
    if (known) {
      await logAudit({
        orgId: known.org_id,
        actorId: null,
        action: error?.code === "user_banned" ? "auth.sign_in_blocked_deactivated" : "auth.sign_in_failed",
        entity: "profile",
        entityId: known.id,
        aal: null,
      });
    }
    return { message: FAILED };
  }

  // Belt and braces: the Auth ban already blocks deactivated users.
  const profile = await getAuthProfile(data.user.id);
  if (!profile || profile.deactivated_at) {
    await supabase.auth.signOut({ scope: "local" });
    return { message: FAILED };
  }

  await ensureDeviceId();
  await logAudit({
    orgId: profile.org_id,
    actorId: profile.id,
    action: "auth.password_verified",
    entity: "profile",
    entityId: profile.id,
    aal: "aal1",
  });

  const dest = safeNextPath(next);
  // The proxy sends users without a factor on to /mfa/setup.
  redirect(dest ? `/mfa/verify?next=${encodeURIComponent(dest)}` : "/mfa/verify");
}
