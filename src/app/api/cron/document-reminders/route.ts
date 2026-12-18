import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { isAuthorizedCronRequest } from "@/lib/auth/cron-secret";
import { sendDueReminders } from "@/lib/server/document-requests";

/**
 * Daily (vercel.json): reminder emails for document requests on the due date and every 3 days
 * after. Called by Vercel Cron with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const sent = await sendDueReminders();
  return NextResponse.json({ sent });
}
