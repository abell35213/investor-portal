import "server-only";

import { requireRole } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";

/**
 * ADMIN ONLY: planned renovation costs. No session can select scope_items.planned_cost_cents (no
 * column privilege); admins read it through public.admin_scope_item_costs(), which returns rows
 * only to an admin of the deal's organization in an aal2 session. This is the one module outside
 * the admin routes allowed to name the cost (tests/unit/internal-data-boundary.test.ts), and every
 * export checks the admin role first.
 */

/** scope item id -> planned cost in cents (null when not set). */
export async function getPlannedCosts(dealId: string): Promise<Map<string, number | null>> {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_scope_item_costs", { p_deal_id: dealId });
  if (error) throw new Error(`loading planned costs failed: ${error.message}`);
  return new Map((data ?? []).map((r) => [r.scope_item_id, r.planned_cost_cents]));
}
