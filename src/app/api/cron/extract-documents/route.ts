import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/auth/cron-secret";
import { runQueuedExtractions } from "@/lib/server/extraction-jobs";

/** Seconds. Jobs start only in the first two minutes, so each has time to finish. */
export const maxDuration = 300;

/**
 * Runs queued AI extractions. Every 15 minutes from .github/workflows/extract-cron.yml (Vercel's
 * Hobby plan allows only daily crons; vercel.json keeps a daily backstop). Bearer CRON_SECRET.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runQueuedExtractions());
}
