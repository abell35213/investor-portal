import "server-only";

import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { uuid } from "@/lib/validation";

/**
 * Deal reads for investors, agents and admins, through the user's own session: RLS
 * decides which deals come back (entity members, assigned agents, admins; never crew).
 * Every query lists its columns. The company's internal numbers live in a separate,
 * admin-only table that these queries never touch.
 */

const DEAL_SUMMARY_COLUMNS = `id, property_id, stage, stage_entered_at, updated_at,
  property:properties!deals_property_id_org_id_fkey(address_line1, address_line2, city, state, postal_code),
  entity:investing_entities!deals_entity_id_org_id_fkey(id, legal_name),
  milestones!milestones_deal_id_org_id_fkey(label, sort_order, status, responsible, due_on, updated_at)`;

/** Every deal the signed-in user may see, newest first. */
export async function listVisibleDeals() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("deals")
    .select(DEAL_SUMMARY_COLUMNS)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`loading deals failed: ${error.message}`);
  return data;
}
export type DealSummary = Awaited<ReturnType<typeof listVisibleDeals>>[number];

const DEAL_ROOM_COLUMNS = `id, property_id, stage, stage_entered_at, updated_at, reserved_on, contract_price_cents, target_close_date, closed_on, terminated_on,
  property:properties!deals_property_id_org_id_fkey(address_line1, address_line2, city, county, state, postal_code, beds, baths, sqft, year_built),
  entity:investing_entities!deals_entity_id_org_id_fkey(id, legal_name),
  milestones!milestones_deal_id_org_id_fkey(id, stage, label, sort_order, status, responsible, investor_description, due_on, completed_on, updated_at),
  events:milestone_events!milestone_events_deal_id_org_id_fkey(id, stage, entered_at, exited_at, actor_role)`;

/**
 * One deal for the deal room, or notFound(). The proxy has already returned a real 404
 * for deals the user can't see; this is the second line.
 */
export async function getDealRoom(id: string) {
  if (!uuid.safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data: deal, error } = await supabase
    .from("deals")
    .select(DEAL_ROOM_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`loading the deal failed: ${error.message}`);
  if (!deal) notFound();

  const { data: contacts } = await supabase.rpc("deal_contacts", { p_deal_id: id });

  return {
    ...deal,
    milestones: [...deal.milestones].sort((a, b) => a.sort_order - b.sort_order),
    events: [...deal.events].sort((a, b) => Date.parse(b.entered_at) - Date.parse(a.entered_at)),
    contacts: contacts ?? [],
  };
}
export type DealRoom = Awaited<ReturnType<typeof getDealRoom>>;

/** One line for an address: "101 Magnolia St, Birmingham, AL 35203". */
export function formatAddress(p: { address_line1: string; address_line2?: string | null; city: string; state: string; postal_code: string }) {
  return [p.address_line1, p.address_line2, `${p.city}, ${p.state} ${p.postal_code}`].filter(Boolean).join(", ");
}
