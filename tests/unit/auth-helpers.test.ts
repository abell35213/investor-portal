import { describe, expect, it } from "vitest";

import { hashDeviceId, isDeviceId, newDeviceId } from "@/lib/auth/devices";
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  isWellFormedRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
  verifyRecoveryCode,
} from "@/lib/auth/recovery-codes";
import { clientIp, describeDevice, userAgent } from "@/lib/auth/request-meta";
import { homeFor, ORG_ROLES } from "@/lib/auth/roles";
import {
  ABSOLUTE_LIFETIME_MS,
  IDLE_TIMEOUT_MS,
  passwordSignInTime,
  sessionStatus,
  shouldTouch,
} from "@/lib/auth/session-policy";
import { generateToken, hashToken, INVITE_TTL_MS, inviteExpiry, isExpired, looksLikeToken } from "@/lib/auth/tokens";

const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });

describe("session policy", () => {
  const t0 = new Date("2026-12-17T12:00:00Z").getTime();

  it("is active within both limits", () => {
    expect(sessionStatus({ signedInAt: t0, lastSeenAt: t0, now: t0 + IDLE_TIMEOUT_MS - 1 })).toBe("active");
  });

  it("times out after 30 idle minutes", () => {
    expect(IDLE_TIMEOUT_MS).toBe(30 * 60 * 1000);
    expect(sessionStatus({ signedInAt: t0, lastSeenAt: t0, now: t0 + IDLE_TIMEOUT_MS })).toBe("idle");
  });

  it("ends 12 hours after sign-in however active the user is", () => {
    expect(ABSOLUTE_LIFETIME_MS).toBe(12 * 60 * 60 * 1000);
    const now = t0 + ABSOLUTE_LIFETIME_MS;
    expect(sessionStatus({ signedInAt: t0, lastSeenAt: now - 1000, now })).toBe("expired");
    expect(sessionStatus({ signedInAt: t0, lastSeenAt: now - 1000, now: now - 1 })).toBe("active");
  });

  it("writes last_seen_at at most once a minute", () => {
    expect(shouldTouch(t0, t0 + 59_999)).toBe(false);
    expect(shouldTouch(t0, t0 + 60_000)).toBe(true);
  });

  it("reads the password time from the amr claim", () => {
    const amr = [
      { method: "totp", timestamp: 1_800_000_100 },
      { method: "password", timestamp: 1_800_000_000 },
    ];
    expect(passwordSignInTime(amr)?.getTime()).toBe(1_800_000_000_000);
    expect(passwordSignInTime(undefined)).toBeNull();
    expect(passwordSignInTime([{ method: "totp", timestamp: 1 }])).toBeNull();
  });
});

describe("invitation tokens", () => {
  it("are 256-bit URL-safe strings, stored only as SHA-256", () => {
    const token = generateToken();
    expect(looksLikeToken(token)).toBe(true);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(generateToken()).not.toBe(token);
  });

  it("matches a known SHA-256 vector", () => {
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("expire 72 hours after sending", () => {
    const sent = new Date("2026-12-17T12:00:00Z");
    expect(INVITE_TTL_MS).toBe(72 * 3600 * 1000);
    expect(inviteExpiry(sent).toISOString()).toBe("2026-12-20T12:00:00.000Z");
    expect(isExpired(inviteExpiry(sent), new Date("2026-12-20T11:59:59Z"))).toBe(false);
    expect(isExpired(inviteExpiry(sent), new Date("2026-12-20T12:00:00Z"))).toBe(true);
    expect(isExpired(null)).toBe(true);
  });

  it("rejects malformed tokens", () => {
    expect(looksLikeToken("short")).toBe(false);
    expect(looksLikeToken("x".repeat(42) + "/")).toBe(false);
  });
});

describe("recovery codes", () => {
  it("generates 10 distinct well-formed codes", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
      expect(isWellFormedRecoveryCode(c)).toBe(true);
    }
  });

  it("ignores case, spaces and dashes when the user types a code", () => {
    expect(normalizeRecoveryCode(" k4m9x - 7qp2a ")).toBe("K4M9X7QP2A");
    expect(isWellFormedRecoveryCode("k4m9x7qp2a")).toBe(true);
    expect(isWellFormedRecoveryCode("K4M9X-7QP2")).toBe(false);
    expect(isWellFormedRecoveryCode("O0O0O-11111")).toBe(false);
  });

  it("hashes with a per-code salt and verifies only the right code", async () => {
    const [code, other] = generateRecoveryCodes(2);
    const h1 = await hashRecoveryCode(code);
    const h2 = await hashRecoveryCode(code);
    expect(h1).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(h1).not.toBe(h2);
    expect(h1).not.toContain(code);
    expect(await verifyRecoveryCode(code, h1)).toBe(true);
    expect(await verifyRecoveryCode(code.toLowerCase().replace("-", " "), h1)).toBe(true);
    expect(await verifyRecoveryCode(other, h1)).toBe(false);
    expect(await verifyRecoveryCode(code, "garbage")).toBe(false);
  });
});

describe("request metadata", () => {
  it("takes the first forwarded IP and validates it", () => {
    expect(clientIp(headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(headers({ "x-real-ip": "::ffff:198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(headers({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(clientIp(headers({ "x-forwarded-for": "not-an-ip'; drop" }))).toBeNull();
    expect(clientIp(headers({}))).toBeNull();
  });

  it("truncates user agents", () => {
    expect(userAgent(headers({ "user-agent": "x".repeat(2000) }))?.length).toBe(1000);
  });

  it("describes devices for emails", () => {
    expect(describeDevice("Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(describeDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18 Mobile Safari/604.1")).toBe("Safari on iOS");
    expect(describeDevice(null)).toBe("an unknown browser");
  });
});

describe("devices and roles", () => {
  it("device ids are UUIDs, stored only as a hash", () => {
    const id = newDeviceId();
    expect(isDeviceId(id)).toBe(true);
    expect(isDeviceId("nope")).toBe(false);
    expect(hashDeviceId(id)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("every role has a home page", () => {
    expect(ORG_ROLES.map(homeFor)).toEqual(["/admin", "/agent", "/crew", "/dashboard"]);
  });
});
