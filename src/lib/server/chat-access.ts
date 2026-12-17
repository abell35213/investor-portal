import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";

/**
 * The AI assistant is for owners and co-owners; viewers are read-only and get no
 * chat (docs/SPEC.md). Read through the user's session, so RLS applies.
 */
export async function canUseChat(user: CurrentUser | null): Promise<boolean> {
  if (!user || user.role !== "investor") return false;
  const supabase = await createClient();
  const { count } = await supabase
    .from("entity_members")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .in("role", ["owner", "co_owner"]);
  return (count ?? 0) > 0;
}
