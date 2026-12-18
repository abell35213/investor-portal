"use server";

import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireRole } from "@/lib/auth/current-user";
import type { FinishAnswer, StartAnswer } from "@/lib/crew/upload-queue";
import { MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";
import { PHOTO_PHASES } from "@/lib/photos/sizing";
import { finishPhotoUpload, startPhotoUpload } from "@/lib/server/photos";
import { setScopeStatus } from "@/lib/server/renovation";
import { uuid } from "@/lib/validation";

/**
 * Crew app actions. Each checks the crew role on the server; RLS then decides whether this crew
 * member may upload to that property or change that scope item (a live assignment only).
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => v || null);

const photoInput = z.object({
  photoId: uuid,
  propertyId: uuid,
  scopeItemId: uuid.nullable(),
  phase: z.enum(PHOTO_PHASES),
  room: optionalText(80),
  altText: optionalText(300),
  capturedAt: z.iso.datetime({ offset: true }).nullable(),
  sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
});
export type PhotoInput = z.input<typeof photoInput>;

export async function startPhotoUploadAction(input: PhotoInput): Promise<StartAnswer> {
  const user = await requireRole("crew");
  const parsed = photoInput.safeParse(input);
  if (!parsed.success) return { ok: false, retryable: false, message: "That photo's details aren't valid. Take it again." };
  return startPhotoUpload(user, parsed.data);
}

export async function finishPhotoUploadAction(photoId: string): Promise<FinishAnswer> {
  const user = await requireRole("crew");
  if (!uuid.safeParse(photoId).success) return { result: "refused", message: "That photo isn't valid." };
  const outcome = await finishPhotoUpload(user, photoId);
  switch (outcome.status) {
    case "clean":
      return { result: "uploaded", message: null };
    case "pending":
      // Not arrived: send the bytes again. Otherwise the server has them and finishes later.
      return /hasn't arrived/.test(outcome.message)
        ? { result: "retry", message: outcome.message }
        : { result: "checking", message: outcome.message };
    case "infected":
      return { result: "refused", message: "This photo failed the virus check and was deleted." };
    case "rejected":
      return { result: "refused", message: outcome.message };
    default:
      return { result: "refused", message: "That photo wasn't found. Take it again." };
  }
}

const statusInput = z.object({ scopeItemId: uuid, status: z.enum(["in_progress", "done"]) });

export async function setScopeStatusAction(input: z.input<typeof statusInput>): Promise<{ ok: boolean; message: string }> {
  const user = await requireRole("crew");
  const parsed = statusInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That change isn't valid." };
  const result = await setScopeStatus(user, parsed.data.scopeItemId, parsed.data.status);
  if (result.ok) revalidatePath("/crew", "layout");
  return result;
}
