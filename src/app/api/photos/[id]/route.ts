import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { getCurrentUser } from "@/lib/auth/current-user";
import { createPhotoLink } from "@/lib/server/photos";
import { uuid } from "@/lib/validation";

const NO_STORE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

/**
 * GET /api/photos/<id>[?size=thumb]: redirects to a 60-second signed URL for a photo the user
 * may see. Pages use this stable URL in <img src>, so permission is checked on every load.
 * Unknown ids, photos the user can't see (viewers, other entities, expired crew) and photos
 * not yet scanned clean all get the same 404.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/photos/[id]">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  const size = request.nextUrl.searchParams.get("size") === "thumb" ? "thumb" : "full";

  const url = await createPhotoLink(id, size);
  if (!url) return NextResponse.json({ error: "not found" }, { status: 404, headers: NO_STORE });
  return NextResponse.redirect(url, { status: 302, headers: NO_STORE });
}
