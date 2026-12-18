import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/auth/cron-secret";
import { rescanPendingDocuments } from "@/lib/server/documents";

/**
 * Daily (vercel.json; Vercel's Hobby plan allows cron jobs at most once a day, so make it hourly
 * on Pro): scans uploads still pending because the scanner was unreachable, and gives up on
 * uploads that never arrived. Called by Vercel Cron with the CRON_SECRET bearer.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await rescanPendingDocuments());
}
