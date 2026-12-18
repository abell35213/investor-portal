import "server-only";

import { requireRole } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";

/**
 * INTERNAL deal numbers: acquisition price, rehab budget and actual, margin (cents).
 * Admin only (CLAUDE.md). This is the only module outside src/app/(app)/admin that may
 * name these fields (tests/unit/internal-data-boundary.test.ts), and every export checks
 * the admin role first. The admin's own session is used, so RLS checks it again.
 */

export type DealInternal = {
  acquisition_price_cents: number | null;
  rehab_budget_cents: number | null;
  rehab_actual_cents: number | null;
  margin_cents: number | null;
  notes: string | null;
  updated_at: string;
};

export async function getDealInternal(dealId: string): Promise<DealInternal | null> {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("deal_internal")
    .select("acquisition_price_cents, rehab_budget_cents, rehab_actual_cents, margin_cents, notes, updated_at")
    .eq("deal_id", dealId)
    .maybeSingle();
  if (error) throw new Error(`loading internal deal data failed: ${error.message}`);
  return data;
}

/** Margin = contract price - acquisition price - rehab (actual when known, else budget). */
export async function suggestedMarginCents(
  contractPriceCents: number | null,
  internal: Pick<DealInternal, "acquisition_price_cents" | "rehab_budget_cents" | "rehab_actual_cents"> | null,
): Promise<number | null> {
  await requireRole("admin");
  const rehab = internal?.rehab_actual_cents ?? internal?.rehab_budget_cents ?? null;
  if (contractPriceCents === null || internal?.acquisition_price_cents == null || rehab === null) return null;
  return contractPriceCents - internal.acquisition_price_cents - rehab;
}
