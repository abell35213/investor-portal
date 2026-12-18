import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/auth/cron-secret";
import { rescanPendingDocuments } from "@/lib/server/documents";
import { rescanPendingPhotos } from "@/lib/server/photos";

/**
 * Daily (vercel.json; Vercel's Hobby plan allows cron jobs at most once a day, so make it hourly
 * on Pro): scans uploads still pending because the scanner was unreachable, and gives up on
 * uploads that never arrived. Renovation photos go through the same pipeline and are retried too. Called by Vercel Cron with the CRON_SECRET bearer.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const documents = await rescanPendingDocuments();
  const photos = await rescanPendingPhotos();
  return NextResponse.json({ ...documents, photos });
}
