import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { logAudit } from "@/lib/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/** Sign out of this device (POST only, so a link or image can't sign anyone out). */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (claims) {
    const admin = createAdminClient();
    await admin.from("user_sessions").update({ revoked_at: new Date().toISOString() }).eq("id", String(claims.session_id));
    const { data: profile } = await admin.from("profiles").select("org_id").eq("id", claims.sub).maybeSingle();
    if (profile) {
      await logAudit({ orgId: profile.org_id, actorId: claims.sub, action: "auth.sign_out", entity: "profile", entityId: claims.sub, aal: claims.aal === "aal2" ? "aal2" : "aal1" });
    }
    await supabase.auth.signOut({ scope: "local" });
  }
  return NextResponse.redirect(new URL("/login?reason=signed_out", request.url), { status: 303 });
}
