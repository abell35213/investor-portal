import "server-only";

import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { centralDate, formatDate } from "@/lib/deals/metrics";
import { reminderDue, reminderQueryCutoff } from "@/lib/documents/reminders";
import { DOCUMENT_TYPE_LABEL, REJECT_REASON_LABEL, type DocumentType, type RejectReason } from "@/lib/documents/types";
import { appUrl, sendEmail } from "@/lib/email/send";
import { documentRequestEmail, documentReviewedEmail } from "@/lib/email/templates";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Document requests. Writes go through the user's session (RLS: admins create and review,
 * assigned agents create on their deals). Emails go to the entity's owners and co-owners,
 * the people who can upload; their addresses are looked up with the service role because an
 * agent can't read investor profiles. Viewers aren't emailed: they can't upload.
 */

const REQUEST_COLUMNS =
  "id, entity_id, deal_id, doc_type, instructions, due_at, status, reject_reason, reviewer_note, submitted_at, reviewed_at, created_at";

export async function listRequestsForEntities(entityIds: string[]) {
  if (entityIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("document_requests").select(REQUEST_COLUMNS).in("entity_id", entityIds).order("created_at", { ascending: false });
  if (error) throw new Error(`loading requests failed: ${error.message}`);
  return data;
}

export async function listRequestsForDeal(dealId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("document_requests").select(REQUEST_COLUMNS).eq("deal_id", dealId).order("created_at", { ascending: false });
  if (error) throw new Error(`loading requests failed: ${error.message}`);
  return data;
}
export type DocumentRequest = Awaited<ReturnType<typeof listRequestsForDeal>>[number];

/** Submitted requests waiting for an admin, oldest first, with the uploaded files. */
export async function listRequestsToReview() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("document_requests")
    .select(
      `${REQUEST_COLUMNS}, entity:investing_entities!document_requests_entity_id_org_id_fkey(legal_name),
       documents!documents_request_id_entity_id_fkey(id, file_name, version, scan_status, created_at)`,
    )
    .eq("status", "submitted")
    .order("submitted_at", { ascending: true });
  if (error) throw new Error(`loading requests failed: ${error.message}`);
  return data;
}

type Recipient = { email: string; full_name: string };

async function uploaders(entityId: string): Promise<{ entityName: string; people: Recipient[] }> {
  const admin = createAdminClient();
  const [{ data: entity }, { data: members }] = await Promise.all([
    admin.from("investing_entities").select("legal_name").eq("id", entityId).maybeSingle(),
    admin
      .from("entity_members")
      .select("role, profiles!entity_members_user_id_org_id_fkey(email, full_name, deactivated_at)")
      .eq("entity_id", entityId)
      .in("role", ["owner", "co_owner"]),
  ]);
  const people = (members ?? [])
    .map((m) => m.profiles)
    .filter((p): p is NonNullable<typeof p> => !!p && !p.deactivated_at)
    .map((p) => ({ email: p.email, full_name: p.full_name }));
  return { entityName: entity?.legal_name ?? "your entity", people };
}

export type NewRequest = {
  entityId: string;
  dealId: string | null;
  docType: DocumentType;
  instructions: string | null;
  dueAt: string | null;
};

export async function createRequest(user: CurrentUser, input: NewRequest): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const id = crypto.randomUUID();
  const { error } = await supabase.from("document_requests").insert({
    id,
    org_id: user.orgId,
    entity_id: input.entityId,
    deal_id: input.dealId,
    doc_type: input.docType,
    instructions: input.instructions,
    due_at: input.dueAt,
    requested_by: user.id,
  });
  if (error) return { ok: false, message: "You can't request that document here." };

  await logAudit({ orgId: user.orgId, actorId: user.id, action: "request.create", entity: "document_requests", entityId: id, aal: user.aal, after: { doc_type: input.docType, entity_id: input.entityId, deal_id: input.dealId } });
  const { entityName, people } = await uploaders(input.entityId);
  for (const p of people) {
    await sendEmail(
      documentRequestEmail({
        to: p.email,
        name: p.full_name,
        item: DOCUMENT_TYPE_LABEL[input.docType],
        entityName,
        dueOn: input.dueAt ? formatDate(input.dueAt) : null,
        link: appUrl("/dashboard"),
        kind: "new",
      }),
    );
  }
  return { ok: true, message: `Requested ${DOCUMENT_TYPE_LABEL[input.docType]}.` };
}

export async function reviewRequest(
  user: CurrentUser,
  requestId: string,
  review: { approved: true } | { approved: false; reason: RejectReason; note: string },
): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("document_requests")
    .update(review.approved ? { status: "approved" } : { status: "rejected", reject_reason: review.reason, reviewer_note: review.note })
    .eq("id", requestId)
    .eq("status", "submitted")
    .select("id, entity_id, doc_type");
  if (error || !data?.length) return { ok: false, message: "That request isn't waiting for review." };
  const request = data[0];

  await logAudit({
    orgId: user.orgId,
    actorId: user.id,
    action: review.approved ? "request.approve" : "request.reject",
    entity: "document_requests",
    entityId: requestId,
    aal: user.aal,
    after: review.approved ? { status: "approved" } : { status: "rejected", reason: review.reason },
  });
  const { entityName, people } = await uploaders(request.entity_id);
  for (const p of people) {
    await sendEmail(
      documentReviewedEmail({
        to: p.email,
        name: p.full_name,
        item: DOCUMENT_TYPE_LABEL[request.doc_type],
        entityName,
        approved: review.approved,
        reason: review.approved ? null : `${REJECT_REASON_LABEL[review.reason]}. ${review.note}`,
        link: appUrl("/dashboard"),
      }),
    );
  }
  return { ok: true, message: review.approved ? "Approved." : "Rejected; the investor was asked to upload it again." };
}

/** Daily job: reminders on the due date and every 3 days after. Service role. */
export async function sendDueReminders(now: Date = new Date()): Promise<number> {
  const admin = createAdminClient();
  const { data: requests } = await admin
    .from("document_requests")
    .select("id, entity_id, doc_type, due_at, last_reminded_on")
    .in("status", ["open", "rejected"])
    .not("due_at", "is", null)
    .lte("due_at", reminderQueryCutoff(now))
    .limit(500);
  let sent = 0;
  for (const r of requests ?? []) {
    if (!reminderDue(r.due_at, now, r.last_reminded_on)) continue;
    // Claim today's reminder first, so two overlapping runs can't both send it.
    const today = centralDate(now);
    const { data: claimed } = await admin
      .from("document_requests")
      .update({ last_reminded_on: today })
      .eq("id", r.id)
      .or(`last_reminded_on.is.null,last_reminded_on.neq.${today}`)
      .select("id");
    if (!claimed?.length) continue;
    const { entityName, people } = await uploaders(r.entity_id);
    for (const p of people) {
      await sendEmail(
        documentRequestEmail({
          to: p.email,
          name: p.full_name,
          item: DOCUMENT_TYPE_LABEL[r.doc_type],
          entityName,
          dueOn: r.due_at ? formatDate(r.due_at) : null,
          link: appUrl("/dashboard"),
          kind: "reminder",
        }),
      );
      sent += 1;
    }
  }
  return sent;
}
