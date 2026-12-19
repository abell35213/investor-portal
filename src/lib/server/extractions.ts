import "server-only";

import { logAudit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/current-user";
import type { DocumentAudience, DocumentType } from "@/lib/documents/types";
import type { ExtractionDocType, ExtractionFields, ExtractionFlag } from "@/lib/extractions/fields";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";

/**
 * AI extractions for admins. Every export checks the admin role first and uses the admin's own
 * session: RLS limits reads to admins, and edits, approval, rejection and re-runs go through the
 * database functions, which check again (active admin, two-factor) and re-run the math checks.
 * Approval with a failed check is refused by the database, whatever this code does.
 *
 * Audit entries name fields and codes, never values.
 */

export type ReviewStatus = "pending" | "needs_review" | "approved" | "rejected" | "superseded";
export type ValidationStatus = "not_run" | "passed" | "failed";

export type ExtractionValidation = {
  check_name: string;
  passed: boolean | null;
  expected: string | null;
  actual: string | null;
  fields: string[];
};

export type ExtractionSummary = {
  id: string;
  doc_type_detected: ExtractionDocType;
  status: ReviewStatus;
  validation_status: ValidationStatus;
  created_at: string;
  reviewed_at: string | null;
  document: { id: string; file_name: string; audience: DocumentAudience; doc_type: DocumentType; deal_id: string | null } | null;
};

export type ExtractionDetail = ExtractionSummary & {
  document_id: string;
  page_start: number;
  page_end: number;
  schema_version: string;
  model_id: string;
  classifier_model_id: string | null;
  model_fields: ExtractionFields;
  fields: ExtractionFields;
  flags: ExtractionFlag[];
  rent_schedule_detected: boolean;
  reject_reason: string | null;
  fields_edited_at: string | null;
  validations: ExtractionValidation[];
  costUsd: number;
};

export type FailedJob = {
  id: string;
  file_name: string;
  doc_type: DocumentType;
  deal_id: string | null;
  extraction_status: string;
  extraction_error_code: string | null;
  updated_at: string;
};

const SUMMARY_COLUMNS =
  "id, doc_type_detected, status, validation_status, created_at, reviewed_at, document:documents(id, file_name, audience, doc_type, deal_id)";

export type ExtractionOverview = {
  toReview: ExtractionSummary[];
  recent: ExtractionSummary[];
  jobs: FailedJob[];
  queued: number;
  monthCostUsd: number;
  toleranceCents: number;
};

export async function listExtractions(): Promise<ExtractionOverview> {
  const admin = await requireRole("admin");
  const supabase = await createClient();
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [toReview, recent, jobs, queued, usage, org] = await Promise.all([
    supabase.from("document_extractions").select(SUMMARY_COLUMNS).eq("status", "needs_review").order("created_at"),
    supabase.from("document_extractions").select(SUMMARY_COLUMNS).in("status", ["approved", "rejected"]).order("reviewed_at", { ascending: false }).limit(20),
    supabase
      .from("documents")
      .select("id, file_name, doc_type, deal_id, extraction_status, extraction_error_code, updated_at")
      .in("extraction_status", ["failed"])
      .order("updated_at", { ascending: false })
      .limit(50),
    supabase.from("documents").select("id", { count: "exact", head: true }).in("extraction_status", ["queued", "processing"]),
    supabase.from("ai_usage").select("cost_usd").gte("created_at", monthStart.toISOString()),
    supabase.from("organizations").select("extraction_tolerance_cents").eq("id", admin.orgId).maybeSingle(),
  ]);
  for (const r of [toReview, recent, jobs, usage]) if (r.error) throw new Error(`loading extractions failed (${r.error.code})`);
  return {
    toReview: (toReview.data ?? []) as ExtractionSummary[],
    recent: (recent.data ?? []) as ExtractionSummary[],
    jobs: jobs.data ?? [],
    queued: queued.count ?? 0,
    monthCostUsd: (usage.data ?? []).reduce((sum, u) => sum + Number(u.cost_usd ?? 0), 0),
    toleranceCents: org.data?.extraction_tolerance_cents ?? 1,
  };
}

export async function getExtraction(id: string): Promise<ExtractionDetail | null> {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("document_extractions")
    .select(
      `${SUMMARY_COLUMNS}, document_id, page_start, page_end, schema_version, model_id, classifier_model_id, model_fields, fields, flags,
       rent_schedule_detected, reject_reason, fields_edited_at,
       validations:extraction_validations(check_name, passed, expected, actual, fields)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`loading extraction failed (${error.code})`);
  if (!data) return null;
  const { data: usage } = await supabase.from("ai_usage").select("cost_usd").eq("document_id", data.document_id);
  return {
    ...(data as unknown as Omit<ExtractionDetail, "costUsd">),
    costUsd: (usage ?? []).reduce((sum, u) => sum + Number(u.cost_usd ?? 0), 0),
  };
}

/** Extractions of the deal's documents, newest first (admin deal page). */
export async function listDealExtractions(dealId: string): Promise<ExtractionSummary[]> {
  await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("document_extractions")
    .select(SUMMARY_COLUMNS.replace("document:documents(", "document:documents!inner("))
    .eq("document.deal_id", dealId)
    .in("status", ["needs_review", "approved", "rejected"])
    .order("created_at", { ascending: false });
  if (error) throw new Error(`loading extractions failed (${error.code})`);
  return (data ?? []) as unknown as ExtractionSummary[];
}

export type ReviewResult = { ok: boolean; message: string };
export type SaveResult = ReviewResult & { validation?: ValidationStatus };

/** Saves corrected fields (only those that changed) and re-runs the checks. */
export async function saveExtractionFields(id: string, changed: ExtractionFields): Promise<SaveResult> {
  const admin = await requireRole("admin");
  const keys = Object.keys(changed);
  if (keys.length === 0) return { ok: true, message: "Nothing changed." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_extraction_fields", { p_extraction_id: id, p_fields: changed as Json });
  if (error) {
    if (error.code === "22023") return { ok: false, message: "One of the values isn't valid. Check the fields and try again." };
    if (error.code === "55000") return { ok: false, message: "This extraction is no longer waiting for review." };
    return { ok: false, message: "You can't edit this extraction." };
  }
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: "extraction.edit",
    entity: "document_extractions",
    entityId: id,
    aal: admin.aal,
    after: { fields: keys, validation: data },
  });
  return {
    ok: true,
    validation: data,
    message: data === "passed" ? "Saved. Every check passes." : "Saved. Some checks still fail.",
  };
}

export async function approveExtraction(id: string, flagsReviewed: boolean): Promise<ReviewResult> {
  const admin = await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("approve_extraction", { p_extraction_id: id, p_flags_reviewed: flagsReviewed });
  if (error) {
    if (error.code === "55000") return { ok: false, message: "This extraction is no longer waiting for review." };
    return { ok: false, message: "You can't approve this extraction." };
  }
  if (data === "checks_failed") return { ok: false, message: "A check fails, so this can't be approved. Correct the highlighted fields first." };
  if (data === "flags_not_reviewed") return { ok: false, message: "Confirm that you checked the flagged pages." };
  await logAudit({
    orgId: admin.orgId,
    actorId: admin.id,
    action: "extraction.approve",
    entity: "document_extractions",
    entityId: id,
    aal: admin.aal,
    after: { flags_reviewed: flagsReviewed },
  });
  return { ok: true, message: "Approved." };
}

export async function rejectExtraction(id: string, reason: string): Promise<ReviewResult> {
  const admin = await requireRole("admin");
  const supabase = await createClient();
  const { error } = await supabase.rpc("reject_extraction", { p_extraction_id: id, p_reason: reason });
  if (error) return { ok: false, message: error.code === "55000" ? "This extraction is no longer waiting for review." : "You can't reject this extraction." };
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "extraction.reject", entity: "document_extractions", entityId: id, aal: admin.aal });
  return { ok: true, message: "Rejected." };
}

/** Puts a document back in the queue. The caller runs it after the response. */
export async function requeueExtraction(documentId: string): Promise<ReviewResult> {
  const admin = await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("requeue_extraction", { p_document_id: documentId });
  if (error) return { ok: false, message: "You can't run this extraction." };
  if (!data) return { ok: false, message: "This document can't be read again right now." };
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "extraction.requeue", entity: "documents", entityId: documentId, aal: admin.aal });
  return { ok: true, message: "Queued. The extraction runs in the background." };
}

export async function setExtractionTolerance(cents: number): Promise<ReviewResult> {
  const admin = await requireRole("admin");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organizations")
    .update({ extraction_tolerance_cents: cents })
    .eq("id", admin.orgId)
    .select("id");
  if (error || !data?.length) return { ok: false, message: "The tolerance couldn't be saved." };
  await logAudit({ orgId: admin.orgId, actorId: admin.id, action: "settings.extraction_tolerance", entity: "organizations", entityId: admin.orgId, aal: admin.aal, after: { cents } });
  return { ok: true, message: "Saved. It applies the next time checks run." };
}
