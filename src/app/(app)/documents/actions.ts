"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { requireRole } from "@/lib/auth/current-user";
import { ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";
import { DOCUMENT_TYPES, UPLOAD_AUDIENCES } from "@/lib/documents/types";
import { signEstimatedClosingReceipt } from "@/lib/server/acknowledgments";
import { finishUpload, startUpload, type StartUploadResult, type UploadOutcome } from "@/lib/server/documents";
import { runExtractionForDocument } from "@/lib/server/extraction-jobs";
import { fullName, uuid, type FormState } from "@/lib/validation";

/**
 * Upload actions shared by investors (into their requests), agents (assigned deals) and
 * admins. Each checks the role on the server; RLS then decides whether the user may upload
 * to that entity, deal and request, and the scan pipeline decides whether the file is kept.
 */

const uploadInput = z.object({
  entityId: uuid,
  dealId: uuid.nullable(),
  requestId: uuid.nullable(),
  docType: z.enum(DOCUMENT_TYPES),
  audience: z.enum(UPLOAD_AUDIENCES),
  fileName: z.string().min(1).max(1000),
  mimeType: z.enum(ALLOWED_MIME_TYPES, { error: "Upload a PDF, JPEG or PNG." }),
  sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES, { error: "That file is larger than 25 MB." }),
  versionOf: uuid.nullable().optional(),
});
export type UploadInput = z.input<typeof uploadInput>;

export async function startUploadAction(input: UploadInput): Promise<StartUploadResult> {
  const user = await requireRole("investor", "agent", "admin");
  const parsed = uploadInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "That upload isn't valid." };
  // Investors upload only investor documents, and only into a request (RLS enforces it too).
  if (user.role === "investor" && (parsed.data.audience !== "investor" || !parsed.data.requestId)) {
    return { ok: false, message: "You can upload only into an item your agent requested." };
  }
  return startUpload(user, parsed.data);
}

export async function finishUploadAction(documentId: string): Promise<UploadOutcome> {
  const user = await requireRole("investor", "agent", "admin");
  if (!uuid.safeParse(documentId).success) return { status: "not_found" };
  const outcome = await finishUpload(user, documentId);
  revalidatePath("/", "layout");
  // A clean closing statement or appraisal is now queued (database trigger); read it once the
  // response is sent. Pages with upload forms set maxDuration for this. The cron picks up
  // anything this misses.
  if (outcome.status === "clean") after(() => runExtractionForDocument(documentId).then(() => undefined));
  return outcome;
}

export async function signReceiptAction(documentId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireRole("investor");
  const name = fullName.safeParse(formData.get("signatureName"));
  const errors: Record<string, string> = {};
  if (formData.get("confirm") !== "on") errors.confirm = "Confirm that you received the statement.";
  if (!name.success) errors.signatureName = "Type your full name to sign.";
  if (!name.success || Object.keys(errors).length > 0) return { errors };
  if (!uuid.safeParse(documentId).success) return { message: "That document isn't available." };
  const result = await signEstimatedClosingReceipt(user, documentId, name.data);
  if (result.ok) revalidatePath("/", "layout");
  return { ok: result.ok, message: result.message };
}
