"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import { centralDate, endOfDayCentral } from "@/lib/deals/metrics";
import { createClient } from "@/lib/supabase/server";
import {
  dealStage,
  fieldErrors,
  milestoneParty,
  milestoneStatus,
  moneyCents,
  optionalDate,
  postalCode,
  propertyState,
  requiredDate,
  uuid,
  type FormState,
} from "@/lib/validation";

/**
 * Admin actions for properties, deals, assignments, milestones and internal numbers.
 * Each one re-checks the admin role on the server first (requireRole), then writes
 * through the admin's own session so RLS checks it again. Audit entries for internal
 * numbers record which fields changed, not the amounts.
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
const optionalBaths = z
  .string()
  .trim()
  .refine((v) => v === "" || (/^\d{1,2}(\.5)?$/.test(v) && Number(v) <= 50), { error: "Enter baths like 2 or 1.5." })
  .transform((v) => (v === "" ? null : Number(v)));

const fail = (message: string): FormState => ({ message });

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------
export async function createProperty(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      addressLine1: text(200).min(1, { error: "Enter the street address." }),
      addressLine2: optionalText(200),
      city: text(100).min(1, { error: "Enter the city." }),
      county: optionalText(100),
      state: propertyState,
      postalCode,
      beds: optionalInt(0, 50),
      baths: optionalBaths,
      sqft: optionalInt(1, 100000),
      yearBuilt: optionalInt(1800, 2100),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .insert({
      org_id: admin.orgId,
      address_line1: v.addressLine1,
      address_line2: v.addressLine2,
      city: v.city,
      county: v.county,
      state: v.state,
      postal_code: v.postalCode,
      beds: v.beds,
      baths: v.baths,
      sqft: v.sqft,
      year_built: v.yearBuilt,
      created_by: admin.id,
    })
    .select("id")
    .single();
  if (error) return fail("The property couldn't be saved.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "property.create", entity: "property", entityId: data.id, aal: "aal2", after: { address: v.addressLine1, city: v.city, state: v.state } });
  revalidatePath("/admin/properties");
  return { ok: true, message: `Added ${v.addressLine1}.` };
}

// ---------------------------------------------------------------------------
// Deals
// ---------------------------------------------------------------------------
export async function createDeal(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      propertyId: uuid.or(z.literal("")).refine((v) => v !== "", { error: "Choose a property." }),
      entityId: uuid.or(z.literal("")).refine((v) => v !== "", { error: "Choose the investing entity." }),
      stage: dealStage,
      reservedOn: optionalDate,
      contractPrice: moneyCents(),
      targetCloseDate: optionalDate,
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("deals")
    .insert({
      org_id: admin.orgId,
      property_id: v.propertyId,
      entity_id: v.entityId,
      stage: v.stage,
      reserved_on: v.reservedOn,
      contract_price_cents: v.contractPrice,
      target_close_date: v.targetCloseDate,
      created_by: admin.id,
    })
    .select("id")
    .single();
  if (error) return fail("The deal couldn't be created. Check the property and entity.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "deal.create", entity: "deal", entityId: data.id, aal: "aal2", after: { property_id: v.propertyId, entity_id: v.entityId, stage: v.stage } });
  revalidatePath("/admin/deals");
  redirect(`/admin/deals/${data.id}`);
}

export async function updateDeal(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      dealId: uuid,
      stage: dealStage,
      reservedOn: optionalDate,
      contractPrice: moneyCents(),
      targetCloseDate: optionalDate,
      closedOn: optionalDate,
      terminatedOn: optionalDate,
    })
    .safeParse({ terminatedOn: "", ...Object.fromEntries(formData), dealId });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: before } = await supabase
    .from("deals")
    .select("stage, reserved_on, contract_price_cents, target_close_date, closed_on, terminated_on")
    .eq("id", v.dealId)
    .maybeSingle();
  if (!before) return fail("That deal no longer exists.");
  const after = {
    stage: v.stage,
    reserved_on: v.reservedOn,
    contract_price_cents: v.contractPrice,
    target_close_date: v.targetCloseDate,
    closed_on: v.closedOn,
    // Starts the retention clock for a deal that fell through (closing date + N years otherwise).
    terminated_on: v.terminatedOn,
  };
  const { error } = await supabase.from("deals").update(after).eq("id", v.dealId);
  if (error) return fail("The deal couldn't be saved.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "deal.update", entity: "deal", entityId: v.dealId, aal: "aal2", before, after });
  revalidatePath(`/admin/deals/${v.dealId}`);
  revalidatePath(`/deals/${v.dealId}`);
  return { ok: true, message: "Deal saved." };
}

// ---------------------------------------------------------------------------
// Internal numbers (deal_internal): admin only, never shown to anyone else
// ---------------------------------------------------------------------------
export async function saveDealInternal(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      dealId: uuid,
      acquisitionPrice: moneyCents(),
      rehabBudget: moneyCents(),
      rehabActual: moneyCents(),
      margin: moneyCents({ allowNegative: true }),
      notes: optionalText(4000),
    })
    .safeParse({ ...Object.fromEntries(formData), dealId });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("deal_internal").upsert(
    {
      deal_id: v.dealId,
      org_id: admin.orgId,
      acquisition_price_cents: v.acquisitionPrice,
      rehab_budget_cents: v.rehabBudget,
      rehab_actual_cents: v.rehabActual,
      margin_cents: v.margin,
      notes: v.notes,
      updated_by: admin.id,
    },
    { onConflict: "deal_id" },
  );
  if (error) return fail("The internal numbers couldn't be saved.");
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: "deal_internal.save",
    entity: "deal",
    entityId: v.dealId,
    aal: "aal2",
    after: { fields: Object.entries(v).filter(([k, val]) => k !== "dealId" && val !== null).map(([k]) => k) },
  });
  revalidatePath(`/admin/deals/${v.dealId}`);
  return { ok: true, message: "Internal numbers saved." };
}

// ---------------------------------------------------------------------------
// Assignments
// ---------------------------------------------------------------------------
export async function assignAgent(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({ dealId: uuid, profileId: uuid.or(z.literal("")).refine((v) => v !== "", { error: "Choose an agent." }) })
    .safeParse({ ...Object.fromEntries(formData), dealId });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const supabase = await createClient();
  const { data: deal } = await supabase.from("deals").select("property_id").eq("id", parsed.data.dealId).maybeSingle();
  if (!deal) return fail("That deal no longer exists.");
  const { data, error } = await supabase
    .from("deal_assignments")
    .insert({
      org_id: admin.orgId,
      deal_id: parsed.data.dealId,
      property_id: deal.property_id,
      profile_id: parsed.data.profileId,
      role: "agent",
      created_by: admin.id,
    })
    .select("id")
    .single();
  if (error) return fail(error.code === "23505" ? "That agent is already on this deal." : "The agent couldn't be assigned.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "assignment.create", entity: "deal_assignment", entityId: data.id, aal: "aal2", after: { deal_id: parsed.data.dealId, profile_id: parsed.data.profileId, role: "agent" } });
  revalidatePath(`/admin/deals/${parsed.data.dealId}`);
  return { ok: true, message: "Agent assigned." };
}

/**
 * Crew access ends at the close of `accessEndsOn` (Central time). When the admin keeps
 * the suggested date (`defaultEndsOn`), the assignment follows Renovation: the database
 * moves its end to 7 days after Renovation is complete.
 */
export async function assignCrew(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      dealId: uuid,
      profileId: uuid.or(z.literal("")).refine((v) => v !== "", { error: "Choose a crew member." }),
      accessEndsOn: requiredDate,
      defaultEndsOn: optionalDate,
    })
    .safeParse({ ...Object.fromEntries(formData), dealId });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const expiresAt = endOfDayCentral(v.accessEndsOn);
  if (Date.parse(expiresAt) <= Date.now()) return { errors: { accessEndsOn: "Choose a date in the future." } };
  const supabase = await createClient();
  const { data: deal } = await supabase.from("deals").select("property_id").eq("id", v.dealId).maybeSingle();
  if (!deal) return fail("That deal no longer exists.");
  const { data, error } = await supabase
    .from("deal_assignments")
    .insert({
      org_id: admin.orgId,
      deal_id: v.dealId,
      property_id: deal.property_id,
      profile_id: v.profileId,
      role: "crew",
      access_expires_at: expiresAt,
      expiry_follows_renovation: v.accessEndsOn === v.defaultEndsOn,
      created_by: admin.id,
    })
    .select("id")
    .single();
  if (error) return fail(error.code === "23505" ? "That crew member is already on this deal." : "The crew member couldn't be assigned.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "assignment.create", entity: "deal_assignment", entityId: data.id, aal: "aal2", after: { deal_id: v.dealId, profile_id: v.profileId, role: "crew", access_expires_at: expiresAt } });
  revalidatePath(`/admin/deals/${v.dealId}`);
  return { ok: true, message: "Crew member assigned." };
}

export async function endAssignment(dealId: string, assignmentId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(dealId).success || !uuid.safeParse(assignmentId).success) return fail("Unknown assignment.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("deal_assignments")
    .update({ ended_at: new Date().toISOString(), ended_reason: "removed" })
    .eq("id", assignmentId)
    .eq("deal_id", dealId)
    .is("ended_at", null)
    .select("id, profile_id, role")
    .maybeSingle();
  if (error || !data) return fail("That assignment has already ended.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "assignment.end", entity: "deal_assignment", entityId: data.id, aal: "aal2", after: { profile_id: data.profile_id, role: data.role } });
  revalidatePath(`/admin/deals/${dealId}`);
  return { ok: true, message: "Assignment ended." };
}

// ---------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------
export async function updateMilestone(dealId: string, milestoneId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      dealId: uuid,
      milestoneId: uuid,
      label: text(200).min(1, { error: "Enter a label." }),
      dueOn: optionalDate,
      responsible: milestoneParty,
      status: milestoneStatus,
      investorDescription: optionalText(1000),
    })
    .safeParse({ ...Object.fromEntries(formData), dealId, milestoneId });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: current } = await supabase
    .from("milestones")
    .select("stage, status, completed_on")
    .eq("id", v.milestoneId)
    .eq("deal_id", v.dealId)
    .maybeSingle();
  if (!current) return fail("That step no longer exists.");
  // Stage steps follow the deal's stage; an admin may only skip or restore them.
  const status = v.status;
  if (current.stage !== null && status !== current.status) {
    const toggle = (status === "skipped" && current.status !== "skipped") || (current.status === "skipped" && status === "pending");
    if (!toggle) return { errors: { status: "Stage steps follow the deal's stage. Move the deal instead, or skip the step." } };
  }
  const completedOn = status === "done" ? (current.completed_on ?? centralDate(new Date())) : null;
  const { error } = await supabase
    .from("milestones")
    .update({
      label: v.label,
      due_on: v.dueOn,
      responsible: v.responsible,
      status,
      investor_description: v.investorDescription,
      completed_on: completedOn,
    })
    .eq("id", v.milestoneId)
    .eq("deal_id", v.dealId);
  if (error) return fail("The step couldn't be saved.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "milestone.update", entity: "milestone", entityId: v.milestoneId, aal: "aal2", after: { label: v.label, due_on: v.dueOn, responsible: v.responsible, status } });
  revalidatePath(`/admin/deals/${v.dealId}`);
  revalidatePath(`/deals/${v.dealId}`);
  return { ok: true, message: "Saved." };
}

export async function addMilestone(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = z
    .object({
      dealId: uuid,
      label: text(200).min(1, { error: "Enter a label." }),
      afterSortOrder: z.coerce.number().int().min(0).max(10000),
      responsible: milestoneParty,
      dueOn: optionalDate,
    })
    .safeParse({ ...Object.fromEntries(formData), dealId });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const supabase = await createClient();
  const { data: steps } = await supabase.from("milestones").select("sort_order").eq("deal_id", v.dealId).order("sort_order");
  if (!steps) return fail("That deal no longer exists.");
  // Place it halfway to the next step (template steps are 10 apart).
  const nextOrder = steps.map((s) => s.sort_order).find((o) => o > v.afterSortOrder) ?? v.afterSortOrder + 10;
  const sortOrder = Math.floor((v.afterSortOrder + nextOrder) / 2);
  if (sortOrder === v.afterSortOrder) return fail("There's no room there. Add the step somewhere else.");
  const { data, error } = await supabase
    .from("milestones")
    .insert({ org_id: admin.orgId, deal_id: v.dealId, label: v.label, sort_order: sortOrder, responsible: v.responsible, due_on: v.dueOn })
    .select("id")
    .single();
  if (error) return fail("The step couldn't be added.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "milestone.create", entity: "milestone", entityId: data.id, aal: "aal2", after: { deal_id: v.dealId, label: v.label } });
  revalidatePath(`/admin/deals/${v.dealId}`);
  revalidatePath(`/deals/${v.dealId}`);
  return { ok: true, message: `Added “${v.label}”.` };
}

export async function removeMilestone(dealId: string, milestoneId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(dealId).success || !uuid.safeParse(milestoneId).success) return fail("Unknown step.");
  const supabase = await createClient();
  // RLS lets admins delete custom steps only; stage steps are skipped instead.
  const { data, error } = await supabase
    .from("milestones")
    .delete()
    .eq("id", milestoneId)
    .eq("deal_id", dealId)
    .is("stage", null)
    .select("id, label")
    .maybeSingle();
  if (error || !data) return fail("Only steps you added can be removed. Skip a stage step instead.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "milestone.delete", entity: "milestone", entityId: data.id, aal: "aal2", before: { label: data.label } });
  revalidatePath(`/admin/deals/${dealId}`);
  revalidatePath(`/deals/${dealId}`);
  return { ok: true, message: "Step removed." };
}

/** Move a custom step up or down past its neighbour. Stage steps keep the stage order. */
export async function moveMilestone(dealId: string, milestoneId: string, direction: "up" | "down"): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(dealId).success || !uuid.safeParse(milestoneId).success) return fail("Unknown step.");
  const supabase = await createClient();
  const { data: steps } = await supabase.from("milestones").select("id, stage, sort_order").eq("deal_id", dealId).order("sort_order");
  const i = steps?.findIndex((s) => s.id === milestoneId) ?? -1;
  if (!steps || i < 0) return fail("That step no longer exists.");
  if (steps[i].stage !== null) return fail("Stage steps stay in stage order.");
  const neighbour = steps[direction === "up" ? i - 1 : i + 1];
  if (!neighbour) return fail(direction === "up" ? "It's already first." : "It's already last.");
  // Land just past the neighbour, between it and the step beyond it.
  const beyond = steps[direction === "up" ? i - 2 : i + 2];
  const target =
    direction === "up"
      ? Math.floor(((beyond?.sort_order ?? Math.max(0, neighbour.sort_order - 10)) + neighbour.sort_order) / 2)
      : Math.floor((neighbour.sort_order + (beyond?.sort_order ?? neighbour.sort_order + 10)) / 2);
  if (target === neighbour.sort_order || (beyond && target === beyond.sort_order)) return fail("There's no room to move it.");
  const { error } = await supabase.from("milestones").update({ sort_order: target }).eq("id", milestoneId).eq("deal_id", dealId);
  if (error) return fail("The step couldn't be moved.");
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "milestone.move", entity: "milestone", entityId: milestoneId, aal: "aal2", after: { sort_order: target } });
  revalidatePath(`/admin/deals/${dealId}`);
  revalidatePath(`/deals/${dealId}`);
  return { ok: true, message: "Moved." };
}
