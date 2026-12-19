/**
 * Route gate used by src/proxy.ts. Pure: the proxy gathers the facts, this
 * decides. The proxy is a convenience layer; the database (restrictive aal2
 * RLS policies) is the real gate, and pages re-check roles on the server.
 */
import { homeFor, type OrgRole } from "./roles";
import type { SessionStatus } from "./session-policy";

export type GateState =
  | { kind: "anonymous" }
  /** Password done, two-factor not done. hasFactor: a verified TOTP factor exists. */
  | { kind: "aal1"; hasFactor: boolean; expired: boolean }
  | {
      kind: "aal2";
      role: OrgRole;
      deactivated: boolean;
      /** null = no app session row for this Auth session (revoked or never recorded). */
      session: SessionStatus | "revoked" | null;
      /** Owner or co-owner of at least one entity. Only gathered for chat paths. */
      canChat?: boolean;
      /**
       * For /deals/<id>: whether RLS lets this user read that deal. Checked here, before
       * the response starts streaming, so an unknown or another entity's deal gets a real
       * 404 status (a notFound() inside a streamed page keeps its 200).
       */
      dealVisible?: boolean;
      /**
       * For /crew/properties/<id>: whether that property is one of this crew member's live
       * assignments. Checked here for the same reason as dealVisible: a real 404 once access ends.
       */
      crewPropertyVisible?: boolean;
      /**
       * Investors only: true while the current version of any first-login disclosure is not
       * accepted. Nothing but the disclosure screen loads until it is false.
       */
      disclosuresPending?: boolean;
    };

export type GateDecision =
  | { action: "next" }
  | { action: "redirect"; to: string }
  /** End the session, then redirect. */
  | { action: "sign_out"; to: string }
  /** Respond 404 (pages) without revealing the route exists for this role. */
  | { action: "not_found" }
  /** API routes get a status instead of a redirect. */
  | { action: "deny"; status: 401 | 403 };

export const PUBLIC_PATHS = ["/login", "/invite"];
/** Machine endpoints (Vercel Cron). No session: each route checks its own bearer secret. */
export const MACHINE_PATHS = ["/api/cron"];
/** Deal rooms: investors (through their entity), assigned agents and admins. Never crew. */
export const DEAL_ROOM_PREFIX = "/deals";
/** First-login disclosures (investors). */
export const DISCLOSURES_PATH = "/disclosures";
/** Document downloads and uploads: investors, agents and admins. Never crew. */
export const DOCUMENTS_API_PREFIX = "/api/documents";
/**
 * Deal financials (Phase 6 routes live here): investors, agents and admins. Never crew. Reserved
 * now so crew are refused from the first financial route on.
 */
export const FINANCIALS_API_PREFIX = "/api/financials";
/**
 * Renovation photos: every signed-in role, crew included. RLS on photos and the storage policy
 * decide per photo (viewers, other entities and expired crew get a 404 from the route).
 */
export const PHOTOS_API_PREFIX = "/api/photos";
/** The crew capture flow for one property: crew with a live assignment on it only. */
export const CREW_PROPERTY_PREFIX = "/crew/properties";
/** APIs crew may never call: documents and money. */
const CREW_FORBIDDEN_API_PREFIXES = [DOCUMENTS_API_PREFIX, FINANCIALS_API_PREFIX];
const MFA_SETUP = "/mfa/setup";
const MFA_STEP_UP = ["/mfa/verify", "/mfa/recovery"];
const SIGN_OUT_PATH = "/logout";

/** Path prefixes that belong to exactly one role. */
const ROLE_AREAS: { prefix: string; role: OrgRole }[] = [
  { prefix: "/admin", role: "admin" },
  { prefix: "/agent", role: "agent" },
  { prefix: "/crew", role: "crew" },
  { prefix: "/dashboard", role: "investor" },
  { prefix: "/chat", role: "investor" },
  { prefix: "/api/chat", role: "investor" },
];

const CHAT_PREFIXES = ["/chat", "/api/chat"];

export function matches(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix + "/");
}

export function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.some((p) => matches(path, p));
}

export function isApiPath(path: string): boolean {
  return matches(path, "/api");
}

export function isChatPath(path: string): boolean {
  return CHAT_PREFIXES.some((p) => matches(path, p));
}

function loginRedirect(path: string, reason?: string): string {
  const params = new URLSearchParams();
  if (reason) params.set("reason", reason);
  if (path !== "/" && !isPublicPath(path) && !path.startsWith("/mfa") && path !== SIGN_OUT_PATH) {
    params.set("next", path);
  }
  const qs = params.toString();
  return qs ? `/login?${qs}` : "/login";
}

/** Only same-site relative paths are honoured as post-sign-in destinations. */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  if (matches(next, "/login") || matches(next, "/mfa") || next === SIGN_OUT_PATH) return null;
  return next;
}

export function decide(path: string, state: GateState): GateDecision {
  const api = isApiPath(path);
  const deny = (status: 401 | 403): GateDecision => ({ action: "deny", status });

  if (path === SIGN_OUT_PATH) return { action: "next" };
  if (MACHINE_PATHS.some((p) => matches(path, p))) return { action: "next" };

  if (state.kind === "anonymous") {
    if (isPublicPath(path)) return { action: "next" };
    return api ? deny(401) : { action: "redirect", to: loginRedirect(path) };
  }

  if (state.kind === "aal1") {
    if (state.expired) return { action: "sign_out", to: loginRedirect(path, "expired") };
    // Invitations stay reachable so someone signed in elsewhere can still open one.
    if (matches(path, "/invite")) return { action: "next" };
    if (api) return deny(401);
    if (!state.hasFactor) {
      return path === MFA_SETUP ? { action: "next" } : { action: "redirect", to: MFA_SETUP };
    }
    return MFA_STEP_UP.includes(path) ? { action: "next" } : { action: "redirect", to: "/mfa/verify" };
  }

  // aal2
  if (state.deactivated) return { action: "sign_out", to: "/login?reason=deactivated" };
  if (state.session === null || state.session === "revoked") {
    return { action: "sign_out", to: loginRedirect(path, "signed_out") };
  }
  if (state.session === "idle") return { action: "sign_out", to: loginRedirect(path, "idle") };
  if (state.session === "expired") return { action: "sign_out", to: loginRedirect(path, "expired") };

  const home = homeFor(state.role);

  // Disclosures come first: an investor who hasn't accepted the current versions reaches
  // nothing else (pages redirect, APIs refuse).
  if (state.role === "investor" && state.disclosuresPending) {
    if (path === DISCLOSURES_PATH) return { action: "next" };
    return api ? deny(403) : { action: "redirect", to: DISCLOSURES_PATH };
  }
  if (path === DISCLOSURES_PATH) return { action: "redirect", to: home };

  if (path === "/" || matches(path, "/login") || matches(path, "/mfa")) {
    return { action: "redirect", to: home };
  }

  const area = ROLE_AREAS.find((a) => matches(path, a.prefix));
  if (area && area.role !== state.role) return api ? deny(403) : { action: "not_found" };

  if (isChatPath(path) && !state.canChat) return api ? deny(403) : { action: "not_found" };

  if (state.role === "crew" && CREW_FORBIDDEN_API_PREFIXES.some((p) => matches(path, p))) return deny(403);

  if (matches(path, CREW_PROPERTY_PREFIX) && state.role === "crew" && state.crewPropertyVisible === false) {
    return { action: "not_found" };
  }

  if (matches(path, DEAL_ROOM_PREFIX)) {
    if (state.role === "crew") return { action: "not_found" };
    if (state.dealVisible === false) return { action: "not_found" };
  }

  return { action: "next" };
}
