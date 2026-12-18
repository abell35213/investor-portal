"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import { STAGE_LABEL } from "@/lib/deals/stages";
import { createClient } from "@/lib/supabase/server";
import { dealStage, fieldErrors, uuid, type FormState } from "@/lib/validation";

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
