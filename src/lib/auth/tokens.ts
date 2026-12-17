import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Invitations expire 72 hours after they are sent (docs/SPEC.md). */
export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;

/** A 256-bit random token, URL-safe. Only ever sent in the invite email. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 hex digest: what the database stores (invitations.token_hash). */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function looksLikeToken(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function inviteExpiry(sentAt: Date): Date {
  return new Date(sentAt.getTime() + INVITE_TTL_MS);
}

export function isExpired(expiresAt: Date | string | null, now: Date = new Date()): boolean {
  if (!expiresAt) return true;
  return new Date(expiresAt).getTime() <= now.getTime();
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
