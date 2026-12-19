"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import { PHOTO_PHASES } from "@/lib/photos/sizing";
import { PROPERTY_SYSTEMS, SCOPE_STATUSES } from "@/lib/renovation/display";
import { deletePhoto, pairPhotos, relabelPhoto, setCoverPhoto, unpairPhotos } from "@/lib/server/photos";
import { createClient } from "@/lib/supabase/server";
import { fieldErrors, moneyCents, optionalDate, uuid, type FormState } from "@/lib/validation";

/**
 * Admin actions for a deal's renovation: scope items (with planned cost), the property's systems
 * and its photos. Each one re-checks the admin role first, then writes through the admin's own
 * session so RLS and the table guards check it again. Audit entries for planned costs record
 * that the cost changed, not the amount.
 */

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const optionalInt = (min: number, max: number) =>
  z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), { error: `Enter a number from ${min} to ${max}.` })
    .transform((v) => (v === "" ? null : Number(v)));
const optionalUuid = z
  .string()
  .trim()
  .refine((v) => v === "" || uuid.safeParse(v).success, { error: "Choose from the list." })
  .transform((v) => v || null);

const fail = (message: string): FormState => ({ message });

function refresh(dealId: string) {
  revalidatePath(`/admin/deals/${dealId}/renovation`);
  revalidatePath(`/deals/${dealId}`);
}

// ---------------------------------------------------------------------------
// Scope items
// ---------------------------------------------------------------------------
const scopeForm = z.object({
  room: text(80).min(1, { error: "Enter the room." }),
  category: text(80).min(1, { error: "Enter a category, like Cabinets or Roof." }),
  description: text(1000).min(1, { error: "Describe the work." }),
  status: z.enum(SCOPE_STATUSES),
  warrantyMonths: optionalInt(0, 600),
  plannedCost: moneyCents(),
  sortOrder: optionalInt(0, 10000),
});

export async function saveScopeItem(
  dealId: string,
  propertyId: string,
  scopeItemId: string | null,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(dealId).success || !uuid.safeParse(propertyId).success || (scopeItemId && !uuid.safeParse(scopeItemId).success)) {
    return fail("That item isn't available.");
  }
  const parsed = scopeForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const fields = {
    room: v.room,
    category: v.category,
    description: v.description,
    status: v.status,
    warranty_months: v.warrantyMonths,
    planned_cost_cents: v.plannedCost,
    sort_order: v.sortOrder ?? 0,
  };
  const supabase = await createClient();
  const { data, error } = scopeItemId
    ? await supabase.from("scope_items").update(fields).eq("id", scopeItemId).eq("deal_id", dealId).select("id")
    : await supabase.from("scope_items").insert({ ...fields, org_id: admin.orgId, deal_id: dealId, property_id: propertyId, created_by: admin.id }).select("id");
  if (error || !data?.length) return fail("The work item couldn't be saved.");
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: scopeItemId ? "scope_item.update" : "scope_item.create",
    entity: "scope_items",
    entityId: data[0].id,
    aal: admin.aal,
    after: { deal_id: dealId, room: v.room, category: v.category, status: v.status, warranty_months: v.warrantyMonths, planned_cost_set: v.plannedCost !== null },
  });
  refresh(dealId);
  return { ok: true, message: scopeItemId ? "Work item saved." : "Work item added." };
}

export async function deleteScopeItem(dealId: string, scopeItemId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(scopeItemId).success) return fail("That item isn't available.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("scope_items").delete().eq("id", scopeItemId).eq("deal_id", dealId).select("id, room, description");
  if (error || !data?.length) return fail("The work item couldn't be deleted.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "scope_item.delete", entity: "scope_items", entityId: scopeItemId, aal: admin.aal, before: { deal_id: dealId, room: data[0].room, description: data[0].description } });
  refresh(dealId);
  return { ok: true, message: "Work item deleted." };
}

// ---------------------------------------------------------------------------
// Systems
// ---------------------------------------------------------------------------
const systemForm = z.object({
  system: z.enum(PROPERTY_SYSTEMS, { error: "Choose a system." }),
  installYear: optionalInt(1900, 2100),
  makeModel: optionalText(200),
  warrantyExpiresAt: optionalDate,
  warrantyDocId: optionalUuid,
  notes: optionalText(1000),
});

export async function saveSystem(
  dealId: string,
  propertyId: string,
  systemId: string | null,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(propertyId).success || (systemId && !uuid.safeParse(systemId).success)) return fail("That system isn't available.");
  const parsed = systemForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const fields = {
    system: v.system,
    install_year: v.installYear,
    make_model: v.makeModel,
    warranty_expires_at: v.warrantyExpiresAt,
    warranty_doc_id: v.warrantyDocId,
    notes: v.notes,
    updated_by: admin.id,
  };
  const supabase = await createClient();
  const { data, error } = systemId
    ? await supabase.from("property_systems").update(fields).eq("id", systemId).eq("property_id", propertyId).select("id")
    : await supabase.from("property_systems").insert({ ...fields, org_id: admin.orgId, property_id: propertyId }).select("id");
  if (error || !data?.length) return fail("The system couldn't be saved.");
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: systemId ? "property_system.update" : "property_system.create",
    entity: "property_systems",
    entityId: data[0].id,
    aal: admin.aal,
    after: { property_id: propertyId, system: v.system, install_year: v.installYear, warranty_expires_at: v.warrantyExpiresAt, warranty_doc_id: v.warrantyDocId },
  });
  refresh(dealId);
  return { ok: true, message: systemId ? "System saved." : "System added." };
}

export async function deleteSystem(dealId: string, systemId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(systemId).success) return fail("That system isn't available.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("property_systems").delete().eq("id", systemId).select("id, system, property_id");
  if (error || !data?.length) return fail("The system couldn't be deleted.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "property_system.delete", entity: "property_systems", entityId: systemId, aal: admin.aal, before: { property_id: data[0].property_id, system: data[0].system } });
  refresh(dealId);
  return { ok: true, message: "System deleted." };
}

// ---------------------------------------------------------------------------
// Photos
// ---------------------------------------------------------------------------
const labelForm = z.object({
  phase: z.enum(PHOTO_PHASES),
  room: optionalText(80),
  altText: optionalText(300),
});

export async function relabelPhotoAction(dealId: string, photoId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(photoId).success) return fail("That photo isn't available.");
  const parsed = labelForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const result = await relabelPhoto(admin, photoId, { room: parsed.data.room, phase: parsed.data.phase, altText: parsed.data.altText });
  if (result.ok) refresh(dealId);
  return result;
}

export async function setCoverAction(dealId: string, photoId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(photoId).success) return fail("That photo isn't available.");
  const result = await setCoverPhoto(admin, photoId);
  if (result.ok) {
    refresh(dealId);
    revalidatePath("/dashboard");
  }
  return result;
}

export async function deletePhotoAction(dealId: string, photoId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(photoId).success) return fail("That photo isn't available.");
  const result = await deletePhoto(admin, photoId);
  if (result.ok) refresh(dealId);
  return result;
}

const pairForm = z.object({
  before: uuid.or(z.literal("")).refine((v) => v !== "", { error: "Choose a Before photo." }),
  after: uuid.or(z.literal("")).refine((v) => v !== "", { error: "Choose an After photo." }),
});

export async function pairPhotosAction(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = pairForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const result = await pairPhotos(admin, parsed.data.before, parsed.data.after);
  if (result.ok) refresh(dealId);
  return result;
}

export async function unpairPhotosAction(dealId: string, pairId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(pairId).success) return fail("That pair isn't available.");
  const result = await unpairPhotos(admin, pairId);
  if (result.ok) refresh(dealId);
  return result;
}
