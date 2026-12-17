import "server-only";

import { cookies, headers } from "next/headers";

import { logAudit } from "@/lib/audit";
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE, hashDeviceId, isDeviceId, newDeviceId } from "@/lib/auth/devices";
import { generateRecoveryCodes, hashRecoveryCode, isWellFormedRecoveryCode, verifyRecoveryCode } from "@/lib/auth/recovery-codes";
import { clientIp, describeDevice, userAgent } from "@/lib/auth/request-meta";
import type { OrgRole } from "@/lib/auth/roles";
import { sendEmail } from "@/lib/email/send";
import { mfaResetEmail, newDeviceEmail } from "@/lib/email/templates";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Account operations that need the service role: things that happen before a
 * user reaches aal2 (when RLS shows them nothing), or that act on another
 * user's Auth record. Every caller authorizes first; every change is audited.
 */

export type AuthProfile = {
  id: string;
  org_id: string;
  email: string;
  full_name: string;
  role: OrgRole;
  deactivated_at: string | null;
};

export async function getAuthProfile(userId: string): Promise<AuthProfile | null> {
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, org_id, email, full_name, role, deactivated_at")
    .eq("id", userId)
    .maybeSingle();
  return data;
}

export async function findProfileByEmail(email: string): Promise<AuthProfile | null> {
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, org_id, email, full_name, role, deactivated_at")
    .eq("email", email.toLowerCase())
    .maybeSingle();
  return data;
}

/** The browser's device id, creating the cookie if needed. Call from an action. */
export async function ensureDeviceId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(DEVICE_COOKIE)?.value;
  if (isDeviceId(existing)) return existing;
  const id = newDeviceId();
  jar.set(DEVICE_COOKIE, id, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" && (process.env.APP_URL ?? "").startsWith("https://"),
    sameSite: "lax",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
  });
  return id;
}

/**
 * After a successful two-factor step: record the app session (for idle and
 * absolute timeouts), the device (email on a new one), last_mfa_at, and audit.
 */
export async function completeTwoFactor(input: {
  profile: AuthProfile;
  sessionId: string;
  signedInAt: Date;
  enrollment: boolean;
}): Promise<void> {
  const admin = createAdminClient();
  const h = await headers();
  const ip = clientIp(h);
  const ua = userAgent(h);
  const deviceHash = hashDeviceId(await ensureDeviceId());
  const now = new Date();

  const { data: known } = await admin
    .from("user_devices")
    .select("id")
    .eq("user_id", input.profile.id)
    .eq("device_hash", deviceHash)
    .maybeSingle();

  let deviceId = known?.id ?? null;
  if (deviceId) {
    await admin.from("user_devices").update({ last_seen_at: now.toISOString(), user_agent: ua }).eq("id", deviceId);
  } else {
    const { data: inserted, error } = await admin
      .from("user_devices")
      .insert({ org_id: input.profile.org_id, user_id: input.profile.id, device_hash: deviceHash, user_agent: ua })
      .select("id")
      .single();
    if (error) throw new Error(`could not record device: ${error.message}`);
    deviceId = inserted.id;
  }

  const { error: sessionError } = await admin.from("user_sessions").upsert({
    id: input.sessionId,
    org_id: input.profile.org_id,
    user_id: input.profile.id,
    device_id: deviceId,
    ip,
    user_agent: ua,
    signed_in_at: input.signedInAt.toISOString(),
    last_seen_at: now.toISOString(),
    revoked_at: null,
  });
  if (sessionError) throw new Error(`could not record session: ${sessionError.message}`);

  await admin.from("profiles").update({ last_mfa_at: now.toISOString() }).eq("id", input.profile.id);

  await logAudit({
    orgId: input.profile.org_id,
    actorId: input.profile.id,
    action: input.enrollment ? "mfa.enrolled" : "auth.sign_in",
    entity: "profile",
    entityId: input.profile.id,
    aal: "aal2",
    after: { session_id: input.sessionId, new_device: !known },
  });

  // A first enrollment is always a "new device"; don't email about it.
  if (!known && !input.enrollment) {
    await sendEmail(
      newDeviceEmail({ to: input.profile.email, name: input.profile.full_name, device: describeDevice(ua), ip, at: now }),
    );
  }
}

/** Replace the user's recovery codes. Returns the plain codes, to be shown once. */
export async function issueRecoveryCodes(profile: AuthProfile): Promise<string[]> {
  const admin = createAdminClient();
  const codes = generateRecoveryCodes();
  const rows = await Promise.all(
    codes.map(async (code) => ({ org_id: profile.org_id, user_id: profile.id, code_hash: await hashRecoveryCode(code) })),
  );
  const { error: delError } = await admin.from("mfa_recovery_codes").delete().eq("user_id", profile.id);
  if (delError) throw new Error(`could not replace recovery codes: ${delError.message}`);
  const { error } = await admin.from("mfa_recovery_codes").insert(rows);
  if (error) throw new Error(`could not store recovery codes: ${error.message}`);
  return codes;
}

/** Marks a matching unused code as used. True only for the one request that wins. */
export async function consumeRecoveryCode(userId: string, code: string): Promise<boolean> {
  if (!isWellFormedRecoveryCode(code)) return false;
  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("mfa_recovery_codes")
    .select("id, code_hash")
    .eq("user_id", userId)
    .is("used_at", null);
  for (const row of rows ?? []) {
    if (await verifyRecoveryCode(code, row.code_hash)) {
      const { data: claimed } = await admin
        .from("mfa_recovery_codes")
        .update({ used_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("used_at", null)
        .select("id");
      return (claimed?.length ?? 0) === 1;
    }
  }
  return false;
}

/** Removes every two-factor factor, so the user must enroll again. */
export async function removeAllFactors(userId: string): Promise<number> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error(`could not list factors: ${error.message}`);
  for (const factor of data.factors) {
    const { error: delError } = await admin.auth.admin.mfa.deleteFactor({ userId, id: factor.id });
    if (delError) throw new Error(`could not delete factor: ${delError.message}`);
  }
  return data.factors.length;
}

/** Ends every session of a user (Auth sessions and app session rows). */
export async function revokeAllSessions(userId: string): Promise<void> {
  const { error } = await createAdminClient().rpc("revoke_user_sessions", { p_user_id: userId });
  if (error) throw new Error(`could not revoke sessions: ${error.message}`);
}

/**
 * Two-factor reset, by a recovery code (self-service) or by an admin after a phone
 * check. The user must enroll a new authenticator; all their sessions end except,
 * for a recovery code, the aal1 session they are using to re-enroll.
 */
export async function resetTwoFactor(input: {
  profile: AuthProfile;
  method: "recovery_code" | "admin_phone";
  verifiedBy: string | null;
  note?: string | null;
  actorAal: "aal1" | "aal2";
}): Promise<void> {
  const admin = createAdminClient();
  const removed = await removeAllFactors(input.profile.id);
  await admin.from("mfa_recovery_codes").delete().eq("user_id", input.profile.id);
  if (input.method === "admin_phone") await revokeAllSessions(input.profile.id);

  const { error } = await admin.from("recovery_events").insert({
    org_id: input.profile.org_id,
    user_id: input.profile.id,
    method: input.method,
    verified_by: input.verifiedBy,
    note: input.note ?? null,
  });
  if (error) throw new Error(`could not record recovery event: ${error.message}`);

  await logAudit({
    orgId: input.profile.org_id,
    actorId: input.verifiedBy ?? input.profile.id,
    action: input.method === "admin_phone" ? "mfa.reset_by_admin" : "mfa.reset_by_recovery_code",
    entity: "profile",
    entityId: input.profile.id,
    aal: input.actorAal,
    before: { factors: removed },
    after: { factors: 0, identity_verified_by_phone: input.method === "admin_phone" },
  });

  await sendEmail(
    mfaResetEmail({
      to: input.profile.email,
      name: input.profile.full_name,
      by: input.method === "admin_phone" ? "admin" : "recovery_code",
      at: new Date(),
    }),
  );
}

/** Admin "deactivate": ban in Auth, end every session, set deactivated_at. */
export async function deactivateUser(input: { profile: AuthProfile; actorId: string; reason: string | null }) {
  const admin = createAdminClient();
  const at = new Date().toISOString();
  // ~100 years: GoTrue's ban is the hard stop for new sign-ins and token refreshes.
  const { error: banError } = await admin.auth.admin.updateUserById(input.profile.id, { ban_duration: "876000h" });
  if (banError) throw new Error(`could not ban user: ${banError.message}`);
  const { error: profileError } = await admin.from("profiles").update({ deactivated_at: at }).eq("id", input.profile.id);
  if (profileError) throw new Error(`could not deactivate profile: ${profileError.message}`);
  await revokeAllSessions(input.profile.id);
  await logAudit({
    orgId: input.profile.org_id,
    actorId: input.actorId,
    action: "user.deactivate",
    entity: "profile",
    entityId: input.profile.id,
    aal: "aal2",
    before: { deactivated_at: null },
    after: { deactivated_at: at, banned: true, sessions_revoked: true, reason: input.reason },
  });
}
