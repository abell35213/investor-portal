"use server";

import "server-only";

import { redirect } from "next/navigation";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { safeNextPath } from "@/lib/auth/gate";
import { pendingDisclosuresFor } from "@/lib/server/acknowledgments";
import { homeFor } from "@/lib/auth/roles";
import { passwordSignInTime } from "@/lib/auth/session-policy";
import {
  completeTwoFactor,
  consumeRecoveryCode,
  getAuthProfile,
  issueRecoveryCodes,
  resetTwoFactor,
  type AuthProfile,
} from "@/lib/server/accounts";
import { createClient } from "@/lib/supabase/server";
import { totpCode, type FormState } from "@/lib/validation";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The password-verified user behind this request, or a redirect to sign-in. */
async function passwordUser(supabase: Supabase): Promise<{ profile: AuthProfile; claims: Record<string, unknown> }> {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims) redirect("/login");
  const profile = await getAuthProfile(claims.sub);
  if (!profile || profile.deactivated_at) {
    await supabase.auth.signOut({ scope: "local" });
    redirect("/login?reason=deactivated");
  }
  return { profile, claims };
}

async function finishTwoFactor(supabase: Supabase, profile: AuthProfile, enrollment: boolean) {
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims || claims.aal !== "aal2") throw new Error("two-factor verification did not upgrade the session");
  await completeTwoFactor({
    profile,
    sessionId: String(claims.session_id),
    signedInAt: passwordSignInTime(claims.amr) ?? new Date(),
    enrollment,
  });
}

export type EnrollmentStart =
  | { ok: true; factorId: string; qrCode: string; secret: string }
  | { ok: false; message: string };

/** Creates a fresh, unverified TOTP factor and returns its QR code. */
export async function startEnrollment(): Promise<EnrollmentStart> {
  const supabase = await createClient();
  const { profile } = await passwordUser(supabase);

  const { data: factors } = await supabase.auth.mfa.listFactors();
  if ((factors?.totp.length ?? 0) > 0) return { ok: false, message: "Two-factor is already set up on this account." };
  // Abandoned attempts leave unverified factors behind; clear them first.
  for (const f of factors?.all ?? []) {
    if (f.factor_type === "totp" && f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Authenticator ${new Date().toISOString()}`,
    issuer: "Investor Portal",
  });
  if (error || !data || data.type !== "totp") {
    return { ok: false, message: "We couldn't start two-factor setup. Reload the page to try again." };
  }
  await logAudit({ orgId: profile.org_id, actorId: profile.id, action: "mfa.enroll_started", entity: "profile", entityId: profile.id, aal: "aal1" });
  return { ok: true, factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

export type EnrollmentResult = FormState & { codes?: string[] };

/** Confirms the first code from the new factor; returns the recovery codes, shown once. */
export async function verifyEnrollment(_prev: EnrollmentResult, formData: FormData): Promise<EnrollmentResult> {
  const parsed = z.object({ factorId: z.uuid(), code: totpCode }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: { code: "Enter the 6-digit code from your authenticator app." } };

  const supabase = await createClient();
  const { profile } = await passwordUser(supabase);
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: parsed.data.factorId, code: parsed.data.code });
  if (error) {
    await logAudit({ orgId: profile.org_id, actorId: profile.id, action: "mfa.enroll_failed", entity: "profile", entityId: profile.id, aal: "aal1" });
    return { errors: { code: "That code didn't work. Check the time on your phone and try the newest code." } };
  }

  await finishTwoFactor(supabase, profile, true);
  const codes = await issueRecoveryCodes(profile);
  return { ok: true, codes };
}

/** The code asked for at every sign-in. */
export async function verifyCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z.object({ code: totpCode, next: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: { code: "Enter the 6-digit code from your authenticator app." } };

  const supabase = await createClient();
  const { profile } = await passwordUser(supabase);
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const factor = factors?.totp[0];
  if (!factor) redirect("/mfa/setup");

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: parsed.data.code });
  if (error) {
    await logAudit({ orgId: profile.org_id, actorId: profile.id, action: "mfa.verify_failed", entity: "profile", entityId: profile.id, aal: "aal1" });
    return { errors: { code: "That code didn't work. Try the newest code from your authenticator app." } };
  }

  await finishTwoFactor(supabase, profile, false);
  // Investors with disclosures to accept go there first (the proxy would hold them there anyway;
  // redirecting here keeps the address bar honest).
  if (profile.role === "investor" && (await pendingDisclosuresFor(profile.id)).length > 0) redirect("/disclosures");
  redirect(safeNextPath(parsed.data.next) ?? homeFor(profile.role));
}

/**
 * A one-time recovery code removes the lost authenticator; the user then enrolls
 * a new one (and gets new codes). Logged, recorded in recovery_events and emailed.
 */
export async function redeemRecoveryCode(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = String(formData.get("code") ?? "");
  const supabase = await createClient();
  const { profile } = await passwordUser(supabase);

  if (!(await consumeRecoveryCode(profile.id, code))) {
    await logAudit({ orgId: profile.org_id, actorId: profile.id, action: "mfa.recovery_code_failed", entity: "profile", entityId: profile.id, aal: "aal1" });
    return { errors: { code: "That recovery code isn't valid or has already been used." } };
  }

  await resetTwoFactor({ profile, method: "recovery_code", verifiedBy: null, actorAal: "aal1" });
  redirect("/mfa/setup");
}
