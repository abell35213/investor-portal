import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/auth/cron-secret";
import { endExpiredCrewAccess } from "@/lib/server/crew-access";

/**
 * Called nightly by Vercel Cron (vercel.json) with `Authorization: Bearer $CRON_SECRET`.
 * src/proxy.ts lets /api/cron through without a session; this check is the gate.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const ended = await endExpiredCrewAccess();
  return NextResponse.json({ ended });
}
