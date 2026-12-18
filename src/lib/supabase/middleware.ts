import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { decide, isChatPath, isPublicPath, matches, CREW_PROPERTY_PREFIX, DEAL_ROOM_PREFIX, type GateDecision, type GateState } from "@/lib/auth/gate";
import { pendingDisclosures } from "@/lib/disclosures";
import { ABSOLUTE_LIFETIME_MS, passwordSignInTime, sessionStatus, shouldTouch } from "@/lib/auth/session-policy";

import type { Database } from "./database.types";
import { getSupabasePublicEnv } from "./env";

/**
 * Runs on every matched request (from src/proxy.ts):
 *  1. refreshes the Supabase session and writes refreshed cookies;
 *  2. works out where the user is in sign-in (anonymous, password only, two-factor);
 *  3. enforces the idle / absolute session limits, revocation and deactivation;
 *  4. redirects or 404s according to src/lib/auth/gate.ts.
 * The database is the real gate (restrictive aal2 RLS); this keeps the UI honest.
 */
export async function updateSession(request: NextRequest) {
  const { url, anonKey } = getSupabasePublicEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // Responses that set auth cookies must never be cached by a CDN.
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Do not put code between createServerClient and getClaims(): getClaims()
  // validates the JWT and triggers the refresh.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const path = request.nextUrl.pathname;

  let state: GateState;
  if (!claims) {
    state = { kind: "anonymous" };
  } else if (claims.aal !== "aal2") {
    const signedInAt = passwordSignInTime(claims.amr);
    const expired = !!signedInAt && Date.now() - signedInAt.getTime() >= ABSOLUTE_LIFETIME_MS;
    let hasFactor = false;
    if (!isPublicPath(path)) {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      hasFactor = aal?.nextLevel === "aal2";
    }
    state = { kind: "aal1", hasFactor, expired };
  } else {
    state = await aal2State(supabase, claims.sub, String(claims.session_id), path);
  }

  return enforce(decide(path, state), request, () => response, supabase);
}

type Client = ReturnType<typeof createServerClient<Database>>;

async function aal2State(supabase: Client, userId: string, sessionId: string, path: string): Promise<GateState> {
  // One round trip: the app session row and the user's own profile (RLS: self).
  const { data: row } = await supabase
    .from("user_sessions")
    .select("signed_in_at, last_seen_at, revoked_at, profiles!inner(role, deactivated_at)")
    .eq("id", sessionId)
    .maybeSingle();

  if (!row) {
    // No session row: revoked (row deleted with the Auth session) or never recorded.
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, deactivated_at")
      .eq("id", userId)
      .maybeSingle();
    return {
      kind: "aal2",
      role: profile?.role ?? "investor",
      deactivated: !profile || !!profile.deactivated_at,
      session: null,
    };
  }

  const profile = row.profiles;
  const status = row.revoked_at
    ? "revoked"
    : sessionStatus({ signedInAt: new Date(row.signed_in_at), lastSeenAt: new Date(row.last_seen_at) });

  if (status === "active" && shouldTouch(new Date(row.last_seen_at))) {
    await supabase.from("user_sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", sessionId);
  }

  let canChat: boolean | undefined;
  if (status === "active" && profile.role === "investor" && isChatPath(path)) {
    const { count } = await supabase
      .from("entity_members")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("role", ["owner", "co_owner"]);
    canChat = (count ?? 0) > 0;
  }

  let dealVisible: boolean | undefined;
  if (status === "active" && profile.role !== "crew" && matches(path, DEAL_ROOM_PREFIX)) {
    dealVisible = await canSeeDeal(supabase, path);
  }

  let crewPropertyVisible: boolean | undefined;
  if (status === "active" && profile.role === "crew" && matches(path, CREW_PROPERTY_PREFIX)) {
    crewPropertyVisible = await canSeeCrewProperty(supabase, path);
  }

  let disclosuresPending: boolean | undefined;
  if (status === "active" && profile.role === "investor") {
    // RLS: the user's own acknowledgments only.
    const { data: accepted, error } = await supabase
      .from("acknowledgments")
      .select("disclosure_key, version")
      .eq("user_id", userId)
      .is("document_id", null);
    // Fail closed: if the check itself fails, hold the investor at the disclosure screen.
    disclosuresPending = !!error || pendingDisclosures(accepted ?? []).length > 0;
  }

  return {
    kind: "aal2",
    role: profile.role,
    deactivated: !!profile.deactivated_at,
    session: status,
    canChat,
    dealVisible,
    crewPropertyVisible,
    disclosuresPending,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /deals/<id>/...: asks the database, as the user, for that one deal id. RLS answers:
 * a deal of another entity, an unassigned deal or an unknown id all return no row.
 */
async function canSeeDeal(supabase: Client, path: string): Promise<boolean> {
  const id = path.split("/")[2];
  if (!id || !UUID.test(id)) return false;
  const { data } = await supabase.from("deals").select("id").eq("id", id).maybeSingle();
  return !!data;
}

/**
 * /crew/properties/<id>/...: asks the database, as the crew member, whether that property is one
 * of their live assignments (crew_properties holds only unexpired, unended ones). An expired,
 * unassigned or unknown property returns no row.
 */
async function canSeeCrewProperty(supabase: Client, path: string): Promise<boolean> {
  const id = path.split("/")[3];
  if (!id || !UUID.test(id)) return false;
  const { data } = await supabase.from("crew_properties").select("property_id").eq("property_id", id).limit(1);
  return (data?.length ?? 0) > 0;
}

async function enforce(
  decision: GateDecision,
  request: NextRequest,
  // A getter: signOut() below replaces the response (with cleared cookies) via setAll.
  current: () => NextResponse,
  supabase: Client,
) {
  const withCookies = (target: NextResponse) => {
    current().cookies.getAll().forEach((c) => target.cookies.set(c));
    target.headers.set("Cache-Control", "private, no-store");
    return target;
  };

  switch (decision.action) {
    case "next":
      return current();
    case "redirect":
      return withCookies(NextResponse.redirect(new URL(decision.to, request.url)));
    case "sign_out":
      // Local scope: ends this browser's session (and clears its cookies via setAll).
      await supabase.auth.signOut({ scope: "local" });
      return withCookies(NextResponse.redirect(new URL(decision.to, request.url)));
    case "not_found":
      // Rewrite to a path no route matches, so Next.js renders the 404 page with a 404 status.
      return withCookies(NextResponse.rewrite(new URL("/_not-found-for-role", request.url)));
    case "deny":
      return withCookies(
        NextResponse.json({ error: decision.status === 401 ? "unauthorized" : "forbidden" }, { status: decision.status }),
      );
  }
}
