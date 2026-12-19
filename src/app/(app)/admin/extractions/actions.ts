"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { requireRole } from "@/lib/auth/current-user";
import { fieldsFor } from "@/lib/extractions/fields";
import { changedFields, parseFieldForm } from "@/lib/extractions/form";
import { runExtractionForDocument } from "@/lib/server/extraction-jobs";
import {
  approveExtraction,
  getExtraction,
  rejectExtraction,
  requeueExtraction,
  saveExtractionFields,
  setExtractionTolerance,
} from "@/lib/server/extractions";
import { uuid, type FormState } from "@/lib/validation";

/**
 * Review actions. Each checks the admin role first; the database functions behind them check
 * again and refuse approval while any check fails.
 */

const done = (result: { ok: boolean; message: string }): FormState => {
  if (result.ok) revalidatePath("/admin/extractions", "layout");
  return result;
};

export async function saveFieldsAction(extractionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole("admin");
  if (!uuid.safeParse(extractionId).success) return { ok: false, message: "Extraction not found." };
  const current = await getExtraction(extractionId);
  if (!current) return { ok: false, message: "Extraction not found." };
  const defs = fieldsFor(current.schema_version);
  const parsed = parseFieldForm(defs, (name) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : null;
  });
  if (Object.keys(parsed.errors).length > 0) return { errors: parsed.errors, message: "Check the highlighted fields." };
  return done(await saveExtractionFields(extractionId, changedFields(defs, current.fields, parsed.fields)));
}

export async function approveAction(extractionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole("admin");
  if (!uuid.safeParse(extractionId).success) return { ok: false, message: "Extraction not found." };
  return done(await approveExtraction(extractionId, formData.get("flagsReviewed") === "on"));
}

const rejectForm = z.object({ reason: z.string().trim().min(1, { error: "Say why it is rejected." }).max(500) });

export async function rejectAction(extractionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole("admin");
  if (!uuid.safeParse(extractionId).success) return { ok: false, message: "Extraction not found." };
  const parsed = rejectForm.safeParse({ reason: formData.get("reason") });
  if (!parsed.success) return { errors: { reason: parsed.error.issues[0]?.message ?? "Say why it is rejected." } };
  return done(await rejectExtraction(extractionId, parsed.data.reason));
}

export async function requeueAction(documentId: string): Promise<FormState> {
  await requireRole("admin");
  if (!uuid.safeParse(documentId).success) return { ok: false, message: "Document not found." };
  const result = await requeueExtraction(documentId);
  if (result.ok) after(() => runExtractionForDocument(documentId).then(() => undefined));
  return done(result);
}

const toleranceForm = z.object({ cents: z.coerce.number().int().min(0).max(100) });

export async function toleranceAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireRole("admin");
  const parsed = toleranceForm.safeParse({ cents: formData.get("cents") });
  if (!parsed.success) return { errors: { cents: "Enter a whole number of cents from 0 to 100." } };
  return done(await setExtractionTolerance(parsed.data.cents));
}
