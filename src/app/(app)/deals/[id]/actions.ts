"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import { endOfDayCentral } from "@/lib/deals/metrics";
import { STAGE_LABEL } from "@/lib/deals/stages";
import { DOCUMENT_TYPES } from "@/lib/documents/types";
import { createRequest } from "@/lib/server/document-requests";
import { createClient } from "@/lib/supabase/server";
import { dealStage, fieldErrors, optionalDate, uuid, type FormState } from "@/lib/validation";

/**
 * Move a deal to another stage: the assigned agent or an admin. The database decides
 * (RLS: assigned agents and admins only; a trigger lets agents change nothing but the
 * stage) and records the stage event, the milestone statuses and the crew end date.
 */
export async function moveDealStage(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireRole("agent", "admin");
  const parsed = z.object({ dealId: uuid, stage: dealStage }).safeParse({ dealId, stage: formData.get("stage") });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { data: before } = await supabase.from("deals").select("stage").eq("id", parsed.data.dealId).maybeSingle();
  if (!before) return { message: "You can't change this deal." };
  if (before.stage === parsed.data.stage) return { message: `The deal is already in ${STAGE_LABEL[before.stage]}.` };

  const { data, error } = await supabase
    .from("deals")
    .update({ stage: parsed.data.stage })
    .eq("id", parsed.data.dealId)
    .select("id, stage")
    .maybeSingle();
  if (error || !data) return { message: "You can't change this deal." };

  await logAudit({
    orgId: user.orgId,
    actorId: user.id,
    action: "deal.stage_change",
    entity: "deal",
    entityId: data.id,
    aal: "aal2",
    before: { stage: before.stage },
    after: { stage: data.stage },
  });
  revalidatePath(`/deals/${data.id}`);
  return { ok: true, message: `Moved to ${STAGE_LABEL[data.stage]}.` };
}

/**
 * Request a document for this deal: the assigned agent or an admin. RLS decides (agents only
 * on deals they are assigned to, never W-9 or proof of funds); the deal's entity is read
 * through the user's session, so an unknown or unassigned deal gets nothing.
 */
export async function requestDealDocument(dealId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireRole("agent", "admin");
  const parsed = z
    .object({
      dealId: uuid,
      docType: z.enum(DOCUMENT_TYPES, { error: "Choose a document type." }),
      instructions: z.string().trim().max(2000).transform((v) => v || null),
      dueOn: optionalDate,
    })
    .safeParse({ dealId, docType: formData.get("docType"), instructions: formData.get("instructions") ?? "", dueOn: formData.get("dueOn") ?? "" });
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };

  const supabase = await createClient();
  const { data: deal } = await supabase.from("deals").select("entity_id").eq("id", parsed.data.dealId).maybeSingle();
  if (!deal) return { message: "You can't request documents on this deal." };
  const result = await createRequest(user, {
    entityId: deal.entity_id,
    dealId: parsed.data.dealId,
    docType: parsed.data.docType,
    instructions: parsed.data.instructions,
    dueAt: parsed.data.dueOn ? endOfDayCentral(parsed.data.dueOn) : null,
  });
  if (result.ok) revalidatePath(`/deals/${parsed.data.dealId}`);
  return { ok: result.ok, message: result.message };
}
