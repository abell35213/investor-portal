import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { downloadDecision, SIGNED_URL_TTL_SECONDS } from "@/lib/documents/download-policy";
import { checkUpload, cleanFileName, EXTENSION, FILE_CHECK_MESSAGE, isAllowedMimeType, MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";
import { sanitizeImage } from "@/lib/documents/image-sanitize";
import { scanBytes } from "@/lib/documents/malware-scan";
import type { DocumentAudience, DocumentType } from "@/lib/documents/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * The document vault on the server.
 *
 * Upload pipeline (docs/SPEC.md "Uploads"):
 *   1. startUpload: the user's own session inserts the documents row, so RLS decides whether
 *      they may upload there. The row starts pending. The server then issues a one-time signed
 *      upload URL for the quarantine bucket (no session role can read quarantine).
 *   2. The browser uploads straight to Storage (Vercel caps function bodies at 4.5 MB).
 *   3. finishUpload / processPendingDocument (service role): fetch from quarantine, check size
 *      and type by content, SHA-256, malware scan, re-encode images, move to the final bucket,
 *      mark the row clean, record file_scans, delete the quarantine copy. Infected or refused
 *      files are deleted from quarantine and never reach a readable bucket. If the scanner is
 *      unreachable the file stays in quarantine and the scheduled job tries again (fail closed).
 *
 * Reads for investors and agents always use the user's session client (RLS). Every query
 * lists its columns.
 */

const QUARANTINE = "quarantine";
const INVESTOR_BUCKET = "investor-docs";
const INTERNAL_BUCKET = "internal-docs";

export type UploadTarget = {
  entityId: string;
  dealId: string | null;
  requestId: string | null;
  docType: DocumentType;
  audience: DocumentAudience;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Add a new version of this document instead of a new document. */
  versionOf?: string | null;
};

export type StartUploadResult =
  | { ok: true; documentId: string; path: string; token: string }
  | { ok: false; message: string };

export type UploadOutcome =
  | { status: "clean"; documentId: string }
  | { status: "infected"; documentId: string }
  | { status: "rejected"; documentId: string; message: string }
  | { status: "pending"; documentId: string; message: string }
  | { status: "not_found" };

function sourceFor(user: CurrentUser): "admin" | "agent" | "investor" | null {
  if (user.role === "admin" || user.role === "agent" || user.role === "investor") return user.role;
  return null;
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function startUpload(user: CurrentUser, target: UploadTarget): Promise<StartUploadResult> {
  const source = sourceFor(user);
  if (!source) return { ok: false, message: "Your account can't upload documents." };
  if (!isAllowedMimeType(target.mimeType)) return { ok: false, message: FILE_CHECK_MESSAGE.unsupported_type };
  if (!Number.isInteger(target.sizeBytes) || target.sizeBytes < 1) return { ok: false, message: FILE_CHECK_MESSAGE.empty };
  if (target.sizeBytes > MAX_UPLOAD_BYTES) return { ok: false, message: FILE_CHECK_MESSAGE.too_large };

  const admin = createAdminClient();
  // A re-upload into the same request becomes the next version of what was sent before.
  let versionGroupId = target.versionOf ?? null;
  if (!versionGroupId && target.requestId) {
    const { data: earlier } = await admin
      .from("documents")
      .select("version_group_id")
      .eq("request_id", target.requestId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    versionGroupId = earlier?.version_group_id ?? null;
  }

  const documentId = randomUUID();
  const supabase = await createClient();
  const { error } = await supabase.from("documents").insert({
    id: documentId,
    org_id: user.orgId,
    entity_id: target.entityId,
    deal_id: target.dealId,
    request_id: target.requestId,
    doc_type: target.docType,
    audience: target.audience,
    source,
    file_name: cleanFileName(target.fileName),
    mime_type: target.mimeType,
    size_bytes: target.sizeBytes,
    // The id itself means "a new document" (version 1); the insert trigger numbers versions.
    version_group_id: versionGroupId ?? documentId,
    uploaded_by: user.id,
  });
  if (error) {
    // RLS refusal (42501), or a constraint such as a deal of another entity.
    return { ok: false, message: "You can't upload that document here." };
  }

  const path = `${user.orgId}/${documentId}`;
  const { data: signed, error: signError } = await admin.storage.from(QUARANTINE).createSignedUploadUrl(path);
  if (signError || !signed) return { ok: false, message: "The upload couldn't be started. Please try again." };
  return { ok: true, documentId, path: signed.path, token: signed.token };
}

/** Called by the uploader's browser once the bytes are in quarantine. */
export async function finishUpload(user: CurrentUser, documentId: string): Promise<UploadOutcome> {
  const { data: doc } = await createAdminClient()
    .from("documents")
    .select("id")
    .eq("id", documentId)
    .eq("uploaded_by", user.id)
    .maybeSingle();
  if (!doc) return { status: "not_found" };
  return processPendingDocument(documentId, user.id);
}

const PROCESS_COLUMNS =
  "id, org_id, entity_id, deal_id, request_id, doc_type, audience, source, file_name, mime_type, quarantine_path, storage_bucket, scan_status, created_at";

/** The scan pipeline for one pending document. Service role; safe to run twice. */
export async function processPendingDocument(documentId: string, actorId: string | null): Promise<UploadOutcome> {
  const admin = createAdminClient();
  const { data: doc } = await admin.from("documents").select(PROCESS_COLUMNS).eq("id", documentId).maybeSingle();
  if (!doc) return { status: "not_found" };
  if (doc.scan_status === "clean") return { status: "clean", documentId };
  if (doc.scan_status === "infected") return { status: "infected", documentId };
  if (doc.scan_status === "rejected") return { status: "rejected", documentId, message: FILE_CHECK_MESSAGE.unsupported_type };
  if (!doc.quarantine_path) return { status: "pending", documentId, message: "The file is still being checked." };

  const { data: blob, error: downloadError } = await admin.storage.from(QUARANTINE).download(doc.quarantine_path);
  if (downloadError || !blob) {
    return { status: "pending", documentId, message: "The file hasn't arrived yet. Please try the upload again." };
  }
  const original = new Uint8Array(await blob.arrayBuffer());
  const audit = { orgId: doc.org_id, actorId, entity: "documents", entityId: doc.id, aal: actorId ? ("aal2" as const) : null };

  // 1. Size and type by content.
  const check = checkUpload(original);
  if (!check.ok) {
    await admin.from("documents").update({ scan_status: "rejected", scanned_at: new Date().toISOString(), quarantine_path: null }).eq("id", doc.id).eq("scan_status", "pending");
    await admin.storage.from(QUARANTINE).remove([doc.quarantine_path]);
    await logAudit({ ...audit, action: "document.refused", after: { reason: check.reason } });
    return { status: "rejected", documentId, message: FILE_CHECK_MESSAGE[check.reason] };
  }
  const originalSha = sha256Hex(original);

  // 2. Malware scan of the bytes as uploaded.
  const verdict = await scanBytes(original, { url: process.env.SCANNER_URL, token: process.env.SCANNER_TOKEN });
  if (verdict.result === "unavailable") {
    console.error(`document ${doc.id}: scan unavailable (${verdict.error}); kept in quarantine`);
    return { status: "pending", documentId, message: "We couldn't check the file for viruses yet. We'll keep trying, and it will appear once it passes." };
  }
  await admin.from("file_scans").insert({
    org_id: doc.org_id,
    document_id: doc.id,
    scanner: verdict.scanner,
    result: verdict.result,
    signature: verdict.result === "infected" ? verdict.signature : null,
    sha256: originalSha,
    size_bytes: original.length,
  });
  if (verdict.result === "infected") {
    await admin.from("documents").update({ scan_status: "infected", scanned_at: new Date().toISOString(), quarantine_path: null }).eq("id", doc.id).eq("scan_status", "pending");
    await admin.storage.from(QUARANTINE).remove([doc.quarantine_path]);
    await logAudit({ ...audit, action: "document.infected", after: { signature: verdict.signature, sha256: originalSha } });
    return { status: "infected", documentId };
  }

  // 3. Strip image metadata, then store at the final path.
  let stored: Uint8Array;
  try {
    stored = await sanitizeImage(original, check.mimeType);
  } catch {
    await admin.from("documents").update({ scan_status: "rejected", scanned_at: new Date().toISOString(), quarantine_path: null }).eq("id", doc.id).eq("scan_status", "pending");
    await admin.storage.from(QUARANTINE).remove([doc.quarantine_path]);
    await logAudit({ ...audit, action: "document.refused", after: { reason: "unreadable_image" } });
    return { status: "rejected", documentId, message: "That image couldn't be read. Try exporting it again as a JPEG or PNG." };
  }
  const bucket = doc.audience === "internal" ? INTERNAL_BUCKET : INVESTOR_BUCKET;
  if (bucket !== doc.storage_bucket) throw new Error(`document ${doc.id}: bucket mismatch`);
  const finalPath = `${doc.org_id}/${doc.entity_id}/${doc.deal_id ?? "entity"}/${doc.id}.${EXTENSION[check.mimeType]}`;
  const { error: uploadError } = await admin.storage
    .from(bucket)
    .upload(finalPath, stored, { contentType: check.mimeType, upsert: false });
  if (uploadError && !/exists/i.test(uploadError.message)) {
    console.error(`document ${doc.id}: storing the clean file failed: ${uploadError.message}`);
    return { status: "pending", documentId, message: "The file passed the checks but couldn't be stored yet. We'll keep trying." };
  }
  const { data: updated } = await admin
    .from("documents")
    .update({
      scan_status: "clean",
      scanned_at: new Date().toISOString(),
      storage_path: finalPath,
      sha256: sha256Hex(stored),
      size_bytes: stored.length,
      mime_type: check.mimeType,
      quarantine_path: null,
    })
    .eq("id", doc.id)
    .eq("scan_status", "pending")
    .select("id");
  await admin.storage.from(QUARANTINE).remove([doc.quarantine_path]);
  if (!updated?.length) return processPendingDocument(documentId, actorId); // another run finished first

  if (doc.request_id) {
    await admin.from("document_requests").update({ status: "submitted" }).eq("id", doc.request_id).in("status", ["open", "rejected"]);
  }
  await logAudit({
    ...audit,
    action: "document.upload",
    after: { doc_type: doc.doc_type, audience: doc.audience, source: doc.source, request_id: doc.request_id, sha256: sha256Hex(stored) },
  });
  return { status: "clean", documentId };
}

/** Scheduled job: retry pending scans; give up on uploads that never arrived after a day. */
export async function rescanPendingDocuments(): Promise<{ processed: number; abandoned: number }> {
  const admin = createAdminClient();
  const { data: pending } = await admin
    .from("documents")
    .select("id, created_at")
    .eq("scan_status", "pending")
    .lt("created_at", new Date(Date.now() - 2 * 60_000).toISOString())
    .order("created_at")
    .limit(50);
  let processed = 0;
  let abandoned = 0;
  for (const doc of pending ?? []) {
    const outcome = await processPendingDocument(doc.id, null);
    const stale = Date.now() - Date.parse(doc.created_at) > 24 * 3_600_000;
    if (outcome.status === "pending" && stale && /hasn't arrived/.test(outcome.message)) {
      await admin.from("documents").update({ scan_status: "rejected", quarantine_path: null }).eq("id", doc.id).eq("scan_status", "pending");
      abandoned += 1;
    } else if (outcome.status !== "pending") {
      processed += 1;
    }
  }
  return { processed, abandoned };
}

// ---------------------------------------------------------------------------
// Reads (the user's session: RLS decides)
// ---------------------------------------------------------------------------
const VAULT_COLUMNS =
  "id, entity_id, deal_id, request_id, doc_type, audience, source, file_name, mime_type, size_bytes, version, version_group_id, visible_to_investor, scan_status, legal_hold, retain_until, prohibited_content_flagged_at, created_at";

export async function listDealDocuments(dealId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("documents").select(VAULT_COLUMNS).eq("deal_id", dealId).order("created_at", { ascending: false });
  if (error) throw new Error(`loading documents failed: ${error.message}`);
  return data;
}

export async function listEntityDocuments(entityIds: string[]) {
  if (entityIds.length === 0) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.from("documents").select(VAULT_COLUMNS).in("entity_id", entityIds).order("created_at", { ascending: false });
  if (error) throw new Error(`loading documents failed: ${error.message}`);
  return data;
}
export type VaultDocument = Awaited<ReturnType<typeof listDealDocuments>>[number];

/** Groups versions: the newest version of each document first, older versions under it. */
export function groupVersions<T extends { version_group_id: string; version: number }>(docs: readonly T[]): { latest: T; older: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const d of docs) groups.set(d.version_group_id, [...(groups.get(d.version_group_id) ?? []), d]);
  return [...groups.values()].map((list) => {
    const sorted = [...list].sort((a, b) => b.version - a.version);
    return { latest: sorted[0], older: sorted.slice(1) };
  });
}

// ---------------------------------------------------------------------------
// Admin switches (session client: RLS allows admins only; triggers guard the rest)
// ---------------------------------------------------------------------------
export async function setVisibleToInvestor(user: CurrentUser, documentId: string, visible: boolean): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("documents").update({ visible_to_investor: visible }).eq("id", documentId).select("id");
  if (error || !data?.length) return false;
  await logAudit({ orgId: user.orgId, actorId: user.id, action: "document.visibility", entity: "documents", entityId: documentId, aal: user.aal, after: { visible_to_investor: visible } });
  return true;
}

export async function setLegalHold(user: CurrentUser, documentId: string, hold: boolean): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("documents").update({ legal_hold: hold }).eq("id", documentId).select("id");
  if (error || !data?.length) return false;
  await logAudit({ orgId: user.orgId, actorId: user.id, action: "document.legal_hold", entity: "documents", entityId: documentId, aal: user.aal, after: { legal_hold: hold } });
  return true;
}

/**
 * Purges a W-9 or proof of funds that shows full tax or bank numbers: flags it, deletes the row
 * (the retention trigger allows only flagged sensitive documents within 30 days, never under
 * legal hold) and removes the file. The audit entry keeps the fingerprint, not the content.
 */
export async function purgeProhibitedDocument(user: CurrentUser, documentId: string): Promise<{ ok: boolean; message: string }> {
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id, doc_type, storage_bucket, storage_path, quarantine_path, legal_hold, created_at")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return { ok: false, message: "Document not found." };
  if (doc.doc_type !== "w9" && doc.doc_type !== "proof_of_funds") return { ok: false, message: "Only a W-9 or proof of funds can be purged." };
  if (doc.legal_hold) return { ok: false, message: "This document is under legal hold." };

  const { error: flagError } = await supabase.from("documents").update({ prohibited_content_flagged_at: new Date().toISOString() }).eq("id", documentId);
  if (flagError) return { ok: false, message: "The document couldn't be flagged." };
  const { error: deleteError, count } = await supabase.from("documents").delete({ count: "exact" }).eq("id", documentId);
  if (deleteError || !count) {
    return { ok: false, message: "It can no longer be purged: the 30-day window has passed. It is kept under normal retention." };
  }
  // The file is either stored (clean) or still in quarantine (scan pending): remove whichever exists.
  const storage = createAdminClient().storage;
  if (doc.storage_path) await storage.from(doc.storage_bucket).remove([doc.storage_path]);
  if (doc.quarantine_path) await storage.from(QUARANTINE).remove([doc.quarantine_path]);
  await logAudit({ orgId: user.orgId, actorId: user.id, action: "document.purge", entity: "documents", entityId: documentId, aal: user.aal, before: { doc_type: doc.doc_type, created_at: doc.created_at }, after: { reason: "prohibited_content" } });
  return { ok: true, message: "The document and its file were deleted." };
}

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------
/**
 * A 60-second signed link for a document the user may read, or null. Three layers decide:
 * RLS on documents (the row must be visible to this user), downloadDecision (clean, stored,
 * internal only for admins), and the storage read policy, because the link is signed with
 * the user's own session. Every link handed out is written to audit_log.
 */
export async function createDownloadLink(user: CurrentUser, documentId: string, opts: { inline?: boolean } = {}): Promise<string | null> {
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id, org_id, file_name, scan_status, storage_path, storage_bucket, audience, doc_type, version")
    .eq("id", documentId)
    .maybeSingle();
  const decision = downloadDecision(doc, user.role);
  if (!doc || !decision.ok) return null;

  const { data: signed, error } = await supabase.storage
    .from(decision.bucket)
    // Inline (the admin review screen shows the PDF beside the fields) or as a download.
    .createSignedUrl(decision.path, SIGNED_URL_TTL_SECONDS, opts.inline ? {} : { download: doc.file_name });
  if (error || !signed?.signedUrl) return null;

  await logAudit({
    orgId: doc.org_id,
    actorId: user.id,
    action: "document.download",
    entity: "documents",
    entityId: doc.id,
    aal: user.aal,
    after: { doc_type: doc.doc_type, version: doc.version, expires_in: SIGNED_URL_TTL_SECONDS, inline: opts.inline === true },
  });
  return signed.signedUrl;
}
