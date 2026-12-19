import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { getCurrentUser } from "@/lib/auth/current-user";
import { createDownloadLink } from "@/lib/server/documents";
import { uuid } from "@/lib/validation";

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

/**
 * GET /api/documents/<id>/download[?inline=1]: checks permission, writes audit_log and redirects to a
 * 60-second signed URL. Unknown ids, documents the user can't read, and files that are not
 * scanned clean all get the same 404. Crew get a 403 from the proxy before this runs.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/documents/[id]/download">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404, headers: NO_STORE });

  // ?inline=1 opens the file in the browser instead of saving it (same checks and audit entry).
  const url = await createDownloadLink(user, id, { inline: request.nextUrl.searchParams.get("inline") === "1" });
  if (!url) return NextResponse.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  return NextResponse.redirect(url, { status: 302, headers: NO_STORE });
}
