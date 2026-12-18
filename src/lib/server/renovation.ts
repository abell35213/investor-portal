import "server-only";

import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";

/**
 * Renovation reads for investors, agents, crew and admins, through the user's own session: RLS
 * decides what comes back (owners, co-owners, live agents and admins; live crew for scope and
 * photos; viewers nothing). Scope is read through scope_item_checklist, which has no cost column,
 * and the table itself refuses the cost column to every session. Every query lists its columns.
 */

const CHECKLIST_COLUMNS = "id, deal_id, property_id, room, category, description, status, warranty_months, sort_order, completed_at";

export async function listScopeChecklist(dealId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("scope_item_checklist")
    .select(CHECKLIST_COLUMNS)
    .eq("deal_id", dealId)
    .order("sort_order")
    .order("room");
  if (error) throw new Error(`loading the scope failed: ${error.message}`);
  // The view's columns are nullable in the generated types; the table's are not.
  return data.map((s) => ({
    id: s.id!,
    deal_id: s.deal_id!,
    property_id: s.property_id!,
    room: s.room!,
    category: s.category!,
    description: s.description!,
    status: s.status!,
    warranty_months: s.warranty_months,
    sort_order: s.sort_order ?? 0,
    completed_at: s.completed_at,
  }));
}
export type ScopeChecklistItem = Awaited<ReturnType<typeof listScopeChecklist>>[number];

/** Scope of the property for crew: through the view, items of deals on that property. */
export async function listPropertyScope(propertyId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("scope_item_checklist")
    .select(CHECKLIST_COLUMNS)
    .eq("property_id", propertyId)
    .order("sort_order")
    .order("room");
  if (error) throw new Error(`loading the scope failed: ${error.message}`);
  return data.map((s) => ({
    id: s.id!,
    room: s.room!,
    category: s.category!,
    description: s.description!,
    status: s.status!,
    sort_order: s.sort_order ?? 0,
  }));
}
export type CrewScopeItem = Awaited<ReturnType<typeof listPropertyScope>>[number];

export async function listPropertySystems(propertyId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("property_systems")
    .select("id, system, install_year, make_model, warranty_expires_at, warranty_doc_id, notes")
    .eq("property_id", propertyId)
    .order("system");
  if (error) throw new Error(`loading systems failed: ${error.message}`);
  // Link a warranty document only when this user may read it (documents RLS decides).
  const docIds = data.map((s) => s.warranty_doc_id).filter((id): id is string => !!id);
  let readable = new Set<string>();
  if (docIds.length) {
    const { data: docs } = await supabase.from("documents").select("id").in("id", docIds);
    readable = new Set((docs ?? []).map((d) => d.id));
  }
  return data.map((s) => ({ ...s, warranty_doc_id: s.warranty_doc_id && readable.has(s.warranty_doc_id) ? s.warranty_doc_id : null }));
}
export type PropertySystemRow = Awaited<ReturnType<typeof listPropertySystems>>[number];

const PHOTO_COLUMNS = "id, property_id, scope_item_id, phase, room, alt_text, ai_room, pair_id, is_cover, scan_status, width, height, captured_at, created_at";

/** Photos of a property. Non-admins only ever get clean ones (RLS); this filters for admins too unless asked. */
export async function listPhotos(propertyId: string, opts: { includeUnchecked?: boolean } = {}) {
  const supabase = await createClient();
  let query = supabase.from("photos").select(PHOTO_COLUMNS).eq("property_id", propertyId);
  if (!opts.includeUnchecked) query = query.eq("scan_status", "clean");
  const { data, error } = await query.order("created_at");
  if (error) throw new Error(`loading photos failed: ${error.message}`);
  return data;
}
export type PhotoRow = Awaited<ReturnType<typeof listPhotos>>[number];

/** Cover photo per property, for deal cards. Properties without one (or hidden from the user) are absent. */
export async function coverPhotosFor(propertyIds: string[]): Promise<Map<string, { id: string; alt_text: string }>> {
  const ids = [...new Set(propertyIds)];
  if (ids.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase
    .from("photos")
    .select("id, property_id, alt_text")
    .in("property_id", ids)
    .eq("is_cover", true)
    .eq("scan_status", "clean");
  return new Map((data ?? []).map((p) => [p.property_id, { id: p.id, alt_text: p.alt_text }]));
}

/**
 * Whether the deal room should show renovation data to this user. Mirrors the database: staff
 * yes; investors only as owner or co-owner of the deal's entity (viewers see documents and
 * financials only). The database refuses viewers anyway; this keeps the page honest.
 */
export async function canSeeRenovation(user: CurrentUser, entityId: string | null): Promise<boolean> {
  if (user.role !== "investor") return true;
  if (!entityId) return false;
  const supabase = await createClient();
  const { data } = await supabase
    .from("entity_members")
    .select("role")
    .eq("entity_id", entityId)
    .eq("user_id", user.id)
    .maybeSingle();
  return data?.role === "owner" || data?.role === "co_owner";
}

/**
 * Crew mark a scope item in progress or done. RLS allows live crew on the deal's property, and
 * the database guard lets crew change the status and nothing else. Admins may set any status.
 */
export async function setScopeStatus(
  user: CurrentUser,
  scopeItemId: string,
  status: "planned" | "in_progress" | "done",
): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("scope_items").update({ status }).eq("id", scopeItemId).select("id, org_id, deal_id");
  if (error || !data?.length) {
    return { ok: false, message: "That item couldn't be updated. Your access to this property may have ended." };
  }
  await logAudit({
    orgId: data[0].org_id,
    actorId: user.id,
    action: "scope_item.status",
    entity: "scope_items",
    entityId: scopeItemId,
    aal: user.aal,
    after: { status, deal_id: data[0].deal_id },
  });
  return { ok: true, message: status === "done" ? "Marked done." : "Marked in progress." };
}
