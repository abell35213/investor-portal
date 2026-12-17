import "server-only";

import { notFound, redirect } from "next/navigation";
import { cache } from "react";

import { createClient } from "@/lib/supabase/server";

import type { OrgRole } from "./roles";

export type CurrentUser = {
  id: string;
  email: string;
  orgId: string;
  role: OrgRole;
  fullName: string;
  phone: string | null;
  aal: "aal1" | "aal2";
  sessionId: string;
};

/**
 * The signed-in, two-factor-verified user, read through the user's own session
 * (so RLS applies). Returns null without an aal2 session or a live profile.
 * Cached per request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims || claims.aal !== "aal2") return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, org_id, role, full_name, phone, deactivated_at")
    .eq("id", claims.sub)
    .maybeSingle();
  if (!profile || profile.deactivated_at) return null;

  return {
    id: profile.id,
    email: profile.email,
    orgId: profile.org_id,
    role: profile.role,
    fullName: profile.full_name,
    phone: profile.phone,
    aal: "aal2",
    sessionId: String(claims.session_id),
  };
});

/** For pages and actions: an aal2 user, or a redirect to sign-in. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For pages and actions limited to some roles. Others get a 404, not a hint. */
export async function requireRole(...roles: OrgRole[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) notFound();
  return user;
}
