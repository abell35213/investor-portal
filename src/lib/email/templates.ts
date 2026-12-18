/**
 * Plain-text email bodies. Kept free of personal data beyond the recipient's own
 * name, and free of anything a phisher could reuse (no codes, no passwords).
 */
import { ENTITY_ROLE_LABEL, ROLE_LABEL, type EntityRole, type OrgRole } from "@/lib/auth/roles";

export type EmailMessage = { to: string; subject: string; text: string; tag: string };

const SIGNATURE = "\n\n- Investor Portal\nIf you didn't expect this email, contact your account manager.";

export function inviteEmail(input: {
  to: string;
  link: string;
  orgRole: OrgRole;
  entityName?: string | null;
  entityRole?: EntityRole | null;
  expiresAt: Date;
}): EmailMessage {
  const what =
    input.orgRole === "investor" && input.entityName && input.entityRole
      ? `${ENTITY_ROLE_LABEL[input.entityRole].toLowerCase()} access to ${input.entityName}`
      : `a ${ROLE_LABEL[input.orgRole].toLowerCase()} account`;
  return {
    to: input.to,
    tag: "invite",
    subject: "You're invited to the Investor Portal",
    text:
      `You've been invited to the Investor Portal with ${what}.\n\n` +
      `Accept the invitation and set up your account here:\n${input.link}\n\n` +
      `This link works once and expires on ${input.expiresAt.toUTCString()}. ` +
      `You'll set a password and connect an authenticator app for two-factor sign-in.` +
      SIGNATURE,
  };
}

export function newDeviceEmail(input: { to: string; name: string; device: string; ip: string | null; at: Date }): EmailMessage {
  return {
    to: input.to,
    tag: "new_device",
    subject: "New sign-in to your Investor Portal account",
    text:
      `Hi ${input.name},\n\nYour account was just signed in from a new device: ${input.device}` +
      `${input.ip ? ` (IP address ${input.ip})` : ""} at ${input.at.toUTCString()}.\n\n` +
      `If this was you, there's nothing to do. If it wasn't, open the portal, choose ` +
      `"Sign out of all devices" on your account page, and contact your account manager right away.` +
      SIGNATURE,
  };
}

export function mfaResetEmail(input: { to: string; name: string; by: "admin" | "recovery_code"; at: Date }): EmailMessage {
  const how =
    input.by === "admin"
      ? "An administrator removed the two-factor authentication on your account after confirming your identity by phone."
      : "A recovery code was used to remove the two-factor authentication on your account.";
  return {
    to: input.to,
    tag: "mfa_reset",
    subject: "Two-factor authentication was reset on your account",
    text:
      `Hi ${input.name},\n\n${how} This happened at ${input.at.toUTCString()}.\n\n` +
      `You'll be asked to connect an authenticator app again the next time you sign in, ` +
      `and you'll get a new set of recovery codes. If you didn't ask for this, contact your account manager right away.` +
      SIGNATURE,
  };
}

/** Document request emails name the item and link to the portal; they never attach files. */
export function documentRequestEmail(input: {
  to: string;
  name: string;
  item: string;
  entityName: string;
  dueOn: string | null;
  link: string;
  kind: "new" | "reminder";
}): EmailMessage {
  const due = input.dueOn ? ` It's due ${input.dueOn}.` : "";
  const opening =
    input.kind === "new"
      ? `We need one more item for ${input.entityName}: ${input.item}.${due}`
      : `A reminder: we still need ${input.item} for ${input.entityName}.${due}`;
  return {
    to: input.to,
    tag: input.kind === "new" ? "document_request" : "document_request_reminder",
    subject: input.kind === "new" ? `Document needed: ${input.item}` : `Reminder: ${input.item} is still needed`,
    text:
      `Hi ${input.name},\n\n${opening}\n\n` +
      `Sign in and upload it under "Items needed":\n${input.link}\n\n` +
      `Never send documents by email. If the document shows a Social Security, EIN or bank account number, ` +
      `cover every digit except the last 4 before uploading.` +
      SIGNATURE,
  };
}

export function documentReviewedEmail(input: {
  to: string;
  name: string;
  item: string;
  entityName: string;
  approved: boolean;
  reason: string | null;
  link: string;
}): EmailMessage {
  return {
    to: input.to,
    tag: input.approved ? "document_approved" : "document_rejected",
    subject: input.approved ? `Approved: ${input.item}` : `Please upload ${input.item} again`,
    text: input.approved
      ? `Hi ${input.name},\n\nThe ${input.item} for ${input.entityName} has been reviewed and approved. Thank you.\n\n${input.link}` + SIGNATURE
      : `Hi ${input.name},\n\nThe ${input.item} for ${input.entityName} couldn't be accepted.\n\nReason: ${input.reason ?? "see the portal"}\n\n` +
        `Please sign in and upload a new copy under "Items needed":\n${input.link}` +
        SIGNATURE,
  };
}
