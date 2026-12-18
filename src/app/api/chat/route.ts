import "server-only";

import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/current-user";
import { canUseChat } from "@/lib/server/chat-access";

/** Placeholder for the Phase 7 assistant. Owners and co-owners only; viewers get 403. */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await canUseChat(user))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  return NextResponse.json({ error: "The assistant isn't available yet." }, { status: 501 });
}
