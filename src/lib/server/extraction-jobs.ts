import "server-only";

import { randomUUID } from "node:crypto";

import { aiModels } from "@/lib/ai/config";
import { createAiClient, type AiClient } from "@/lib/ai/client";
import { AiError, errorCode, isRetryable } from "@/lib/ai/errors";
import { runPipeline } from "@/lib/ai/pipeline";
import type { UsageRecord } from "@/lib/ai/usage";
import type { Json } from "@/lib/supabase/database.types";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The extraction job runner. SERVICE ROLE: the only extraction code that uses it (with the
 * cron route that calls it). It claims queued documents (public.claim_extraction_jobs, one
 * UPDATE ... RETURNING), reads the stored file, runs the pipeline, saves each section through
 * public.record_extraction (which runs the checks) and logs every AI call to ai_usage.
 *
 * Failures are saved and logged as codes only. Rate limits, overload and network errors go back
 * to the queue while attempts remain (3 in all); everything else fails for an admin to look at.
 */

type Admin = ReturnType<typeof createAdminClient>;
type Job = { id: string; org_id: string; attempts: number };
export type JobOutcome = "extracted" | "failed" | "queued";

const DOC_COLUMNS = "id, org_id, mime_type, storage_bucket, storage_path, scan_status";

async function finish(admin: Admin, documentId: string, status: JobOutcome, code: string | null) {
  await admin
    .from("documents")
    .update({ extraction_status: status, extraction_error_code: code })
    .eq("id", documentId)
    .eq("extraction_status", "processing");
}

function usageWriter(admin: Admin, orgId: string, documentId: string) {
  return async (u: UsageRecord) => {
    const { error } = await admin.from("ai_usage").insert({
      org_id: orgId,
      feature: u.feature,
      model_id: u.modelId,
      input_tokens: u.inputTokens,
      output_tokens: u.outputTokens,
      cached_tokens: u.cachedTokens,
      cache_write_tokens: u.cacheWriteTokens,
      cost_usd: u.costUsd,
      user_id: null, // a system job, not a person's request
      document_id: documentId,
    });
    // Every call must be logged; a call that can't be is a failed job.
    if (error) throw new AiError("internal_error");
    if (u.costUsd === null) console.error(`ai_usage: no price for model ${u.modelId}`);
  };
}

async function processJob(admin: Admin, job: Job, client: AiClient | undefined): Promise<JobOutcome> {
  try {
    const { data: doc } = await admin.from("documents").select(DOC_COLUMNS).eq("id", job.id).maybeSingle();
    if (!doc?.storage_path || doc.scan_status !== "clean") throw new AiError("file_missing");
    const { data: blob, error: downloadError } = await admin.storage.from(doc.storage_bucket).download(doc.storage_path);
    if (downloadError || !blob) throw new AiError("file_missing");

    const result = await runPipeline(
      { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: doc.mime_type },
      { client: client ?? createAiClient(), models: aiModels(), recordUsage: usageWriter(admin, doc.org_id, doc.id) },
    );
    // One id per run: sections of the same file supersede only earlier runs, not each other.
    const runId = randomUUID();
    for (const s of result.sections) {
      const { error } = await admin.rpc("record_extraction", {
        p_run_id: runId,
        p_document_id: doc.id,
        p_doc_type_detected: s.docTypeDetected,
        p_page_start: s.pageStart,
        p_page_end: s.pageEnd,
        p_schema_version: s.schemaVersion,
        p_model_id: s.modelId,
        p_classifier_model_id: s.classifierModelId,
        p_fields: s.fields as Json,
        p_flags: s.flags as Json,
        p_rent_schedule_detected: s.rentScheduleDetected,
      });
      if (error) {
        // A Postgres code (e.g. 22023), never the values.
        console.error(`extraction ${job.id}: record_extraction refused (${error.code})`);
        throw new AiError("schema_invalid");
      }
    }
    await finish(admin, job.id, "extracted", result.sections.length > 0 ? null : "no_extractable_section");
    return "extracted";
  } catch (error) {
    const code = errorCode(error);
    const retry = isRetryable(code) && job.attempts < 3;
    console.error(`extraction ${job.id}: ${code}${retry ? " (queued again)" : ""}`);
    await finish(admin, job.id, retry ? "queued" : "failed", code);
    return retry ? "queued" : "failed";
  }
}

async function claim(admin: Admin, documentId: string | null): Promise<Job | null> {
  const { data, error } = await admin.rpc("claim_extraction_jobs", { p_limit: 1, ...(documentId ? { p_document_id: documentId } : {}) });
  if (error) {
    console.error(`extraction claim failed (${error.code})`);
    return null;
  }
  return data?.[0] ?? null;
}

/** Runs the extraction of one document if it is queued (the upload's after() hook). */
export async function runExtractionForDocument(documentId: string, client?: AiClient): Promise<JobOutcome | null> {
  const admin = createAdminClient();
  const job = await claim(admin, documentId);
  return job ? processJob(admin, job, client) : null;
}

/**
 * The scheduled run: claims one job at a time and starts new ones only during the first
 * `startWithinMs`, so a job is rarely cut off by the function's time limit (a cut-off job goes
 * back to the queue after 15 minutes).
 */
export async function runQueuedExtractions(
  { startWithinMs = 120_000, maxJobs = 20 }: { startWithinMs?: number; maxJobs?: number } = {},
  client?: AiClient,
): Promise<Record<JobOutcome, number>> {
  const admin = createAdminClient();
  const started = Date.now();
  const counts: Record<JobOutcome, number> = { extracted: 0, failed: 0, queued: 0 };
  for (let i = 0; i < maxJobs && Date.now() - started < startWithinMs; i++) {
    const job = await claim(admin, null);
    if (!job) break;
    counts[await processJob(admin, job, client)] += 1;
  }
  return counts;
}
