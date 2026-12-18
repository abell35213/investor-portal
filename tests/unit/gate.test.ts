import { describe, expect, it } from "vitest";

import { decide, safeNextPath, type GateState } from "@/lib/auth/gate";
import type { OrgRole } from "@/lib/auth/roles";

const anon: GateState = { kind: "anonymous" };
const aal1NoFactor: GateState = { kind: "aal1", hasFactor: false, expired: false };
const aal1WithFactor: GateState = { kind: "aal1", hasFactor: true, expired: false };
const aal2 = (role: OrgRole, extra: Partial<Extract<GateState, { kind: "aal2" }>> = {}): GateState => ({
  kind: "aal2",
  role,
  deactivated: false,
  session: "active",
  ...extra,
});

describe("anonymous visitors", () => {
  it("can open sign-in and invitation pages", () => {
    expect(decide("/login", anon)).toEqual({ action: "next" });
    expect(decide("/invite/abc", anon)).toEqual({ action: "next" });
  });

  it.each(["/", "/dashboard", "/admin", "/mfa/setup", "/account", "/chat"])("are sent to sign-in from %s", (path) => {
    const d = decide(path, anon);
    expect(d.action).toBe("redirect");
    expect(d.action === "redirect" && d.to.startsWith("/login")).toBe(true);
  });

  it("keeps the destination for after sign-in", () => {
    expect(decide("/admin/users", anon)).toEqual({ action: "redirect", to: "/login?next=%2Fadmin%2Fusers" });
  });

  it("get 401 from APIs", () => {
    expect(decide("/api/chat", anon)).toEqual({ action: "deny", status: 401 });
  });
});

describe("password done, two-factor not done (aal1)", () => {
  it("without a factor, can only reach enrollment", () => {
    expect(decide("/mfa/setup", aal1NoFactor)).toEqual({ action: "next" });
    for (const path of ["/", "/dashboard", "/admin", "/mfa/verify", "/account", "/login"]) {
      expect(decide(path, aal1NoFactor)).toEqual({ action: "redirect", to: "/mfa/setup" });
    }
  });

  it("with a factor, can only reach the code and recovery pages", () => {
    expect(decide("/mfa/verify", aal1WithFactor)).toEqual({ action: "next" });
    expect(decide("/mfa/recovery", aal1WithFactor)).toEqual({ action: "next" });
    for (const path of ["/", "/dashboard", "/admin", "/mfa/setup", "/account"]) {
      expect(decide(path, aal1WithFactor)).toEqual({ action: "redirect", to: "/mfa/verify" });
    }
  });

  it("gets 401 from APIs", () => {
    expect(decide("/api/chat", aal1WithFactor)).toEqual({ action: "deny", status: 401 });
  });

  it("is signed out after the absolute lifetime", () => {
    expect(decide("/mfa/verify", { kind: "aal1", hasFactor: true, expired: true })).toEqual({
      action: "sign_out",
      to: "/login?reason=expired",
    });
  });
});

describe("two-factor sessions (aal2)", () => {
  it.each([
    ["admin", "/admin"],
    ["agent", "/agent"],
    ["crew", "/crew"],
    ["investor", "/dashboard"],
  ] as const)("%s lands on %s", (role, home) => {
    expect(decide("/", aal2(role))).toEqual({ action: "redirect", to: home });
    expect(decide("/login", aal2(role))).toEqual({ action: "redirect", to: home });
    expect(decide("/mfa/setup", aal2(role))).toEqual({ action: "redirect", to: home });
    expect(decide(home, aal2(role))).toEqual({ action: "next" });
    expect(decide("/account", aal2(role))).toEqual({ action: "next" });
  });

  it.each([
    ["investor", "/admin"],
    ["investor", "/agent/x"],
    ["agent", "/admin/users"],
    ["crew", "/dashboard"],
    ["admin", "/crew"],
    ["agent", "/chat"],
  ] as const)("%s gets a 404 for %s", (role, path) => {
    expect(decide(path, aal2(role, { canChat: true }))).toEqual({ action: "not_found" });
  });

  it("viewers (no chat right) get 404 on chat pages and 403 on the chat API", () => {
    expect(decide("/chat", aal2("investor", { canChat: false }))).toEqual({ action: "not_found" });
    expect(decide("/api/chat", aal2("investor", { canChat: false }))).toEqual({ action: "deny", status: 403 });
  });

  it("owners and co-owners reach chat", () => {
    expect(decide("/chat", aal2("investor", { canChat: true }))).toEqual({ action: "next" });
    expect(decide("/api/chat", aal2("investor", { canChat: true }))).toEqual({ action: "next" });
  });

  it("deactivated users are signed out", () => {
    expect(decide("/dashboard", aal2("investor", { deactivated: true }))).toEqual({
      action: "sign_out",
      to: "/login?reason=deactivated",
    });
  });

  it.each([
    [null, "signed_out"],
    ["revoked", "signed_out"],
    ["idle", "idle"],
    ["expired", "expired"],
  ] as const)("session %s signs the user out with reason %s", (session, reason) => {
    const d = decide("/dashboard", aal2("investor", { session }));
    expect(d).toEqual({ action: "sign_out", to: `/login?reason=${reason}&next=%2Fdashboard` });
  });

  it.each(["investor", "agent", "admin"] as const)("%s reaches a deal room they can see", (role) => {
    expect(decide("/deals/123", aal2(role, { dealVisible: true }))).toEqual({ action: "next" });
  });

  it.each(["investor", "agent", "admin"] as const)("%s gets a real 404 for a deal they cannot see", (role) => {
    expect(decide("/deals/123", aal2(role, { dealVisible: false }))).toEqual({ action: "not_found" });
  });

  it("crew get a 404 on every deal room, visible or not", () => {
    expect(decide("/deals/123", aal2("crew", { dealVisible: true }))).toEqual({ action: "not_found" });
    expect(decide("/deals", aal2("crew"))).toEqual({ action: "not_found" });
  });

  it("always lets /logout through", () => {
    expect(decide("/logout", aal2("investor", { deactivated: true }))).toEqual({ action: "next" });
    expect(decide("/logout", anon)).toEqual({ action: "next" });
  });
});

describe("scheduled jobs", () => {
  it("reach /api/cron without a session (the route checks its own secret)", () => {
    expect(decide("/api/cron/expire-crew-access", anon)).toEqual({ action: "next" });
    expect(decide("/api/cron/expire-crew-access", aal2("investor"))).toEqual({ action: "next" });
  });

  it("does not open look-alike paths", () => {
    expect(decide("/api/cronx", anon)).toEqual({ action: "deny", status: 401 });
    expect(decide("/api/chat", anon)).toEqual({ action: "deny", status: 401 });
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/admin/users", "/admin/users"],
    ["//evil.example", null],
    ["/\\evil.example", null],
    ["https://evil.example", null],
    ["/login", null],
    ["/mfa/verify", null],
    ["/invite/abc", "/invite/abc"],
    ["/logout", null],
    [null, null],
  ])("%s -> %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
