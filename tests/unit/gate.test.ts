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

describe("first-login disclosures (investors)", () => {
  const pending = aal2("investor", { disclosuresPending: true });

  it.each(["/dashboard", "/deals/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11", "/account", "/chat", "/"])(
    "hold an investor at the disclosure screen from %s",
    (path) => {
      expect(decide(path, pending)).toEqual({ action: "redirect", to: "/disclosures" });
    },
  );

  it("let the disclosure screen and sign-out through", () => {
    expect(decide("/disclosures", pending)).toEqual({ action: "next" });
    expect(decide("/logout", pending)).toEqual({ action: "next" });
  });

  it("refuse APIs, document downloads included, until accepted", () => {
    expect(decide("/api/documents/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11/download", pending)).toEqual({ action: "deny", status: 403 });
    expect(decide("/api/chat", { ...pending, canChat: true } as GateState)).toEqual({ action: "deny", status: 403 });
  });

  it("send everyone else away from the disclosure screen", () => {
    expect(decide("/disclosures", aal2("investor", { disclosuresPending: false }))).toEqual({ action: "redirect", to: "/dashboard" });
    expect(decide("/disclosures", aal2("admin"))).toEqual({ action: "redirect", to: "/admin" });
  });

  it("don't hold staff", () => {
    expect(decide("/admin", aal2("admin", { disclosuresPending: true }))).toEqual({ action: "next" });
  });

  it("still sign out an idle investor first", () => {
    expect(decide("/disclosures", aal2("investor", { disclosuresPending: true, session: "idle" })).action).toBe("sign_out");
  });
});

describe("document API", () => {
  const path = "/api/documents/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11/download";

  it("is closed to crew", () => {
    expect(decide(path, aal2("crew"))).toEqual({ action: "deny", status: 403 });
  });

  it("is open to investors, agents and admins (the route and RLS decide per document)", () => {
    for (const role of ["investor", "agent", "admin"] as const) {
      expect(decide(path, aal2(role, role === "investor" ? { disclosuresPending: false } : {}))).toEqual({ action: "next" });
    }
  });

  it("needs a session", () => {
    expect(decide(path, anon)).toEqual({ action: "deny", status: 401 });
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

describe("financials API (Phase 6 routes)", () => {
  it("is closed to crew, whatever the path below it", () => {
    for (const path of ["/api/financials", "/api/financials/deals/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11", "/api/financials/portfolio"]) {
      expect(decide(path, aal2("crew"))).toEqual({ action: "deny", status: 403 });
    }
  });

  it("is open to investors, agents and admins", () => {
    for (const role of ["investor", "agent", "admin"] as const) {
      expect(decide("/api/financials/portfolio", aal2(role, role === "investor" ? { disclosuresPending: false } : {}))).toEqual({ action: "next" });
    }
  });

  it("does not catch look-alike paths", () => {
    expect(decide("/api/financialsx", aal2("crew"))).toEqual({ action: "next" });
  });
});

describe("photo API", () => {
  const path = "/api/photos/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11";

  it("is open to every signed-in role, crew included (RLS decides per photo)", () => {
    for (const role of ["investor", "agent", "admin", "crew"] as const) {
      expect(decide(path, aal2(role, role === "investor" ? { disclosuresPending: false } : {}))).toEqual({ action: "next" });
    }
  });

  it("needs a two-factor session", () => {
    expect(decide(path, anon)).toEqual({ action: "deny", status: 401 });
    expect(decide(path, { kind: "aal1", hasFactor: true, expired: false })).toEqual({ action: "deny", status: 401 });
  });

  it("is held back until an investor accepts the disclosures", () => {
    expect(decide(path, aal2("investor", { disclosuresPending: true }))).toEqual({ action: "deny", status: 403 });
  });
});

describe("crew app", () => {
  it("serves the capture flow to crew only", () => {
    expect(decide("/crew/properties/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11", aal2("crew"))).toEqual({ action: "next" });
    for (const role of ["investor", "agent", "admin"] as const) {
      expect(decide("/crew/properties/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11", aal2(role, role === "investor" ? { disclosuresPending: false } : {}))).toEqual({ action: "not_found" });
    }
  });
});

describe("crew property pages", () => {
  const path = "/crew/properties/0b5e2c1a-2f1d-4d6e-9a43-1c3f8f1e2a11";
  it("404 once the property is not a live assignment (expired, ended, unknown)", () => {
    expect(decide(path, aal2("crew", { crewPropertyVisible: false }))).toEqual({ action: "not_found" });
  });
  it("open while the assignment is live", () => {
    expect(decide(path, aal2("crew", { crewPropertyVisible: true }))).toEqual({ action: "next" });
  });
});
