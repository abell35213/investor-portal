/**
 * Session limits (docs/SPEC.md): 30-minute idle timeout and 12-hour maximum
 * session. Pure functions so the proxy logic is unit-tested.
 */
export const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000;
/** last_seen_at is written at most this often, to keep the proxy cheap. */
export const TOUCH_INTERVAL_MS = 60 * 1000;

export type SessionStatus = "active" | "idle" | "expired";

export function sessionStatus(input: {
  signedInAt: Date | number;
  lastSeenAt: Date | number;
  now?: Date | number;
}): SessionStatus {
  const now = Number(input.now ?? Date.now());
  if (now - Number(input.signedInAt) >= ABSOLUTE_LIFETIME_MS) return "expired";
  if (now - Number(input.lastSeenAt) >= IDLE_TIMEOUT_MS) return "idle";
  return "active";
}

export function shouldTouch(lastSeenAt: Date | number, now: Date | number = Date.now()): boolean {
  return Number(now) - Number(lastSeenAt) >= TOUCH_INTERVAL_MS;
}

type AmrEntry = { method: string; timestamp: number };

/**
 * When the user typed their password for this session, from the JWT `amr`
 * claim (seconds since epoch). Returns null if the claim has no password entry.
 */
export function passwordSignInTime(amr: unknown): Date | null {
  if (!Array.isArray(amr)) return null;
  const entry = (amr as AmrEntry[]).find(
    (a) => a && typeof a === "object" && a.method === "password" && typeof a.timestamp === "number",
  );
  return entry ? new Date(entry.timestamp * 1000) : null;
}
