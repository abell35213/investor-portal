"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireRole } from "@/lib/auth/current-user";
import { endOfDayCentral } from "@/lib/deals/metrics";
import { DOCUMENT_TYPES, REJECT_REASONS } from "@/lib/documents/types";
import { createRequest, reviewRequest } from "@/lib/server/document-requests";
import { purgeProhibitedDocument, setLegalHold, setVisibleToInvestor } from "@/lib/server/documents";
import { fieldErrors, optionalDate, uuid, type FormState } from "@/lib/validation";

/**
 * Admin document actions: the "visible to investor" switch, legal hold, purging a W-9 or proof
 * of funds that shows full numbers, and creating and reviewing document requests. Each checks
 * the admin role first and writes through the admin's own session, so RLS and the table
 * triggers check again.
 */

const done = (ok: boolean, message: string): FormState => {
  if (ok) revalidatePath("/", "layout");
  return { ok, message };
};

export async function setVisibleAction(documentId: string, visible: boolean): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(documentId).success) return done(false, "Document not found.");
  const ok = await setVisibleToInvestor(admin, documentId, visible);
  return done(ok, ok ? (visible ? "Now visible to the investor." : "Hidden from the investor.") : "Only investor documents can be shown to investors.");
}

export async function setLegalHoldAction(documentId: string, hold: boolean): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(documentId).success) return done(false, "Document not found.");
  const ok = await setLegalHold(admin, documentId, hold);
  return done(ok, ok ? (hold ? "Legal hold placed." : "Legal hold lifted.") : "The legal hold couldn't be changed.");
}

export async function purgeDocumentAction(documentId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(documentId).success) return done(false, "Document not found.");
  const result = await purgeProhibitedDocument(admin, documentId);
  return done(result.ok, result.message);
}

const requestForm = z.object({
  entityId: uuid,
  dealId: z.union([z.literal(""), uuid]).transform((v) => v || null),
  docType: z.enum(DOCUMENT_TYPES, { error: "Choose a document type." }),
  instructions: z.string().trim().max(2000).transform((v) => v || null),
  dueOn: optionalDate,
});

export async function createRequestAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  const parsed = requestForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const v = parsed.data;
  const result = await createRequest(admin, {
    entityId: v.entityId,
    dealId: v.dealId,
    docType: v.docType,
    instructions: v.instructions,
    dueAt: v.dueOn ? endOfDayCentral(v.dueOn) : null,
  });
  return done(result.ok, result.message);
}

export async function approveRequestAction(requestId: string): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(requestId).success) return done(false, "Request not found.");
  const result = await reviewRequest(admin, requestId, { approved: true });
  return done(result.ok, result.message);
}

const rejectForm = z.object({
  reason: z.enum(REJECT_REASONS, { error: "Choose a reason." }),
  note: z.string().trim().min(1, { error: "Tell the investor what to fix." }).max(2000),
});

export async function rejectRequestAction(requestId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireRole("admin");
  if (!uuid.safeParse(requestId).success) return done(false, "Request not found.");
  const parsed = rejectForm.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const result = await reviewRequest(admin, requestId, { approved: false, reason: parsed.data.reason, note: parsed.data.note });
  return done(result.ok, result.message);
}
