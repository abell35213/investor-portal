import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { logAudit } from "@/lib/audit";
import type { CurrentUser } from "@/lib/auth/current-user";
import { checkUpload, MAX_UPLOAD_BYTES } from "@/lib/documents/file-type";
import { scanBytes } from "@/lib/documents/malware-scan";
import { arrivedWhileAssigned } from "@/lib/photos/access";
import { processPhoto } from "@/lib/photos/process-image";
import type { PhotoPhase } from "@/lib/photos/sizing";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Renovation photos on the server.
 *
 * Upload pipeline (same shape as documents, see src/lib/server/documents.ts):
 *   1. startPhotoUpload: the crew member's own session inserts the photos row, so RLS decides
 *      (a live crew assignment on the property). The id is chosen by the phone, so a retried
 *      upload finds its row again instead of making a second one. The server then issues a
 *      one-time signed upload URL into the quarantine bucket, which no session role can read.
 *   2. The phone uploads the compressed JPEG straight to Storage.
 *   3. finishPhotoUpload / processPendingPhoto (service role): type by content, malware scan,
 *      re-encode (upright, at most 2000 px, JPEG 80, no metadata) plus a thumbnail, store both
 *      in property-photos, mark the row clean, record file_scans, delete the quarantine copy.
 *      If the scanner is unreachable the photo stays in quarantine and the scheduled job retries.
 *
 * Crew access is re-checked at every step, not only by RLS on the first insert: a retry that
 * reuses a pending row and the finish step ask the crew member's own session whether the property
 * is still a live assignment, and the pipeline itself (finish and the scheduled rescan) accepts a
 * crew photo only if its bytes reached quarantine while the assignment was live.
 *
 * Reads and admin changes use the user's session client (RLS). Every query lists its columns.
 */

const QUARANTINE = "quarantine";
export const PHOTO_BUCKET = "property-photos";

export type PhotoUploadMeta = {
  photoId: string;
  propertyId: string;
  scopeItemId: string | null;
  phase: PhotoPhase;
  room: string | null;
  altText: string | null;
  capturedAt: string | null;
  sizeBytes: number;
};

/**
 * retryable: false means the queue on the phone should stop trying (access ended, bad input);
 * true means try again later (network, storage hiccup).
 */
export type StartPhotoUploadResult =
  | { ok: true; done: false; path: string; token: string }
  | { ok: true; done: true }
  | { ok: false; retryable: boolean; message: string };

export type PhotoOutcome =
  | { status: "clean"; photoId: string }
  | { status: "infected"; photoId: string }
  | { status: "rejected"; photoId: string; message: string }
  | { status: "pending"; photoId: string; message: string }
  | { status: "not_found" };

const ACCESS_ENDED = "You can no longer upload to this property. Your access may have ended; check with the office.";

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Asked through the crew member's own session: crew_properties lists only live assignments. */
async function crewStillAssigned(propertyId: string): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("crew_properties").select("property_id").eq("property_id", propertyId).limit(1);
  return !error && (data?.length ?? 0) > 0;
}

/** Refuses a pending photo whose uploader no longer has access: rejected, quarantine copy deleted. */
async function refuseAccessEnded(photo: { id: string; org_id: string; quarantine_path: string | null }, actorId: string | null) {
  const admin = createAdminClient();
  await admin.from("photos").update({ scan_status: "rejected", scanned_at: new Date().toISOString(), quarantine_path: null }).eq("id", photo.id).eq("scan_status", "pending");
  if (photo.quarantine_path) await admin.storage.from(QUARANTINE).remove([photo.quarantine_path]);
  await logAudit({ orgId: photo.org_id, actorId, entity: "photos", entityId: photo.id, aal: actorId ? "aal2" : null, action: "photo.refused", after: { reason: "access_ended" } });
}

/** When the quarantine copy was last written, from Storage's own record, or null if it isn't there. */
async function quarantineWrittenAt(path: string): Promise<string | null> {
  const slash = path.lastIndexOf("/");
  const folder = path.slice(0, slash);
  const name = path.slice(slash + 1);
  const { data, error } = await createAdminClient().storage.from(QUARANTINE).list(folder, { search: name, limit: 10 });
  if (error) return null;
  const file = data?.find((f) => f.name === name);
  return file?.updated_at ?? file?.created_at ?? null;
}

export async function startPhotoUpload(user: CurrentUser, meta: PhotoUploadMeta): Promise<StartPhotoUploadResult> {
  if (user.role !== "crew" && user.role !== "admin") return { ok: false, retryable: false, message: "Your account can't upload photos." };
  if (!Number.isInteger(meta.sizeBytes) || meta.sizeBytes < 1 || meta.sizeBytes > MAX_UPLOAD_BYTES) {
    return { ok: false, retryable: false, message: "That photo is empty or too large." };
  }
  const admin = createAdminClient();

  // A retry of an upload that already reached the server: reuse the row.
  const { data: existing, error: lookupError } = await admin
    .from("photos")
    .select("id, uploaded_by, property_id, scan_status, quarantine_path")
    .eq("id", meta.photoId)
    .maybeSingle();
  if (lookupError) return { ok: false, retryable: true, message: "The upload couldn't be started. It will try again." };

  let quarantinePath: string;
  if (existing) {
    if (existing.uploaded_by !== user.id || existing.property_id !== meta.propertyId) {
      return { ok: false, retryable: false, message: "That photo can't be uploaded here." };
    }
    if (existing.scan_status === "clean") return { ok: true, done: true };
    if (existing.scan_status !== "pending" || !existing.quarantine_path) {
      return { ok: false, retryable: false, message: "That photo was refused. Take it again." };
    }
    // The row was made while access was live; a retry gets a new upload URL only if it still is.
    if (user.role === "crew" && !(await crewStillAssigned(existing.property_id))) {
      await refuseAccessEnded({ id: existing.id, org_id: user.orgId, quarantine_path: existing.quarantine_path }, user.id);
      return { ok: false, retryable: false, message: ACCESS_ENDED };
    }
    quarantinePath = existing.quarantine_path;
  } else {
    const supabase = await createClient();
    const { error } = await supabase.from("photos").insert({
      id: meta.photoId,
      org_id: user.orgId,
      property_id: meta.propertyId,
      scope_item_id: meta.scopeItemId,
      phase: meta.phase,
      room: meta.room,
      alt_text: meta.altText ?? "", // blank: the insert trigger writes "Before photo: Kitchen"
      source: user.role === "admin" ? "admin" : "crew",
      captured_at: meta.capturedAt,
      uploaded_by: user.id,
    });
    if (error) {
      // 42501: RLS refused (no live assignment); 23503/23514: the property or scope item doesn't
      // match. Neither gets better by retrying. Anything else may be a passing fault.
      const terminal = ["42501", "23503", "23514", "22P02"].includes(error.code ?? "");
      return terminal
        ? { ok: false, retryable: false, message: ACCESS_ENDED }
        : { ok: false, retryable: true, message: "The upload couldn't be started. It will try again." };
    }
    quarantinePath = `photos/${user.orgId}/${meta.photoId}`;
  }

  const { data: signed, error: signError } = await admin.storage
    .from(QUARANTINE)
    .createSignedUploadUrl(quarantinePath, { upsert: true });
  if (signError || !signed) return { ok: false, retryable: true, message: "The upload couldn't be started. It will try again." };
  return { ok: true, done: false, path: signed.path, token: signed.token };
}

/** Called by the uploader's phone once the bytes are in quarantine. */
export async function finishPhotoUpload(user: CurrentUser, photoId: string): Promise<PhotoOutcome> {
  const { data: photo } = await createAdminClient()
    .from("photos")
    .select("id, org_id, property_id, scan_status, quarantine_path")
    .eq("id", photoId)
    .eq("uploaded_by", user.id)
    .maybeSingle();
  if (!photo) return { status: "not_found" };
  if (user.role === "crew" && photo.scan_status === "pending" && !(await crewStillAssigned(photo.property_id))) {
    await refuseAccessEnded(photo, user.id);
    return { status: "rejected", photoId, message: ACCESS_ENDED };
  }
  return processPendingPhoto(photoId, user.id);
}

const PROCESS_COLUMNS = "id, org_id, property_id, phase, room, source, uploaded_by, quarantine_path, scan_status";

/** The scan and re-encode pipeline for one pending photo. Service role; safe to run twice. */
export async function processPendingPhoto(photoId: string, actorId: string | null): Promise<PhotoOutcome> {
  const admin = createAdminClient();
  const { data: photo } = await admin.from("photos").select(PROCESS_COLUMNS).eq("id", photoId).maybeSingle();
  if (!photo) return { status: "not_found" };
  if (photo.scan_status === "clean") return { status: "clean", photoId };
  if (photo.scan_status === "infected") return { status: "infected", photoId };
  if (photo.scan_status === "rejected") return { status: "rejected", photoId, message: "That photo was refused." };
  if (!photo.quarantine_path) return { status: "pending", photoId, message: "The photo is still being checked." };

  const { data: blob, error: downloadError } = await admin.storage.from(QUARANTINE).download(photo.quarantine_path);
  if (downloadError || !blob) {
    return { status: "pending", photoId, message: "The photo hasn't arrived yet. It will try again." };
  }
  const original = new Uint8Array(await blob.arrayBuffer());
  const audit = { orgId: photo.org_id, actorId, entity: "photos", entityId: photo.id, aal: actorId ? ("aal2" as const) : null };

  const reject = async (reason: string, message: string): Promise<PhotoOutcome> => {
    await admin.from("photos").update({ scan_status: "rejected", scanned_at: new Date().toISOString(), quarantine_path: null }).eq("id", photo.id).eq("scan_status", "pending");
    await admin.storage.from(QUARANTINE).remove([photo.quarantine_path!]);
    await logAudit({ ...audit, action: "photo.refused", after: { reason } });
    return { status: "rejected", photoId, message };
  };

  // 0. A crew photo counts only if its bytes arrived while the uploader still had access. This
  //    covers the scheduled rescan too, which runs whether or not the phone called finish.
  if (photo.source === "crew") {
    const [writtenAt, { data: assignments }, { data: uploader }] = await Promise.all([
      quarantineWrittenAt(photo.quarantine_path),
      admin
        .from("deal_assignments")
        .select("created_at, access_expires_at, ended_at")
        .eq("profile_id", photo.uploaded_by ?? "")
        .eq("property_id", photo.property_id)
        .eq("role", "crew"),
      admin.from("profiles").select("role, deactivated_at").eq("id", photo.uploaded_by ?? "").maybeSingle(),
    ]);
    if (!writtenAt || !arrivedWhileAssigned(assignments ?? [], uploader ?? null, writtenAt)) {
      return reject("access_ended", ACCESS_ENDED);
    }
  }

  // 1. Size and type by content: a photo is a JPEG or PNG.
  const check = checkUpload(original);
  if (!check.ok || check.mimeType === "application/pdf") {
    return reject(check.ok ? "not_an_image" : check.reason, "That file isn't a photo. Take it again with the camera.");
  }
  const originalSha = sha256Hex(original);

  // 2. Malware scan of the bytes as uploaded. Fails closed.
  const verdict = await scanBytes(original, { url: process.env.SCANNER_URL, token: process.env.SCANNER_TOKEN });
  if (verdict.result === "unavailable") {
    console.error(`photo ${photo.id}: scan unavailable (${verdict.error}); kept in quarantine`);
    return { status: "pending", photoId, message: "The photo is saved and waiting for its virus check. It will appear once it passes." };
  }
  await admin.from("file_scans").insert({
    org_id: photo.org_id,
    photo_id: photo.id,
    scanner: verdict.scanner,
    result: verdict.result,
    signature: verdict.result === "infected" ? verdict.signature : null,
    sha256: originalSha,
    size_bytes: original.length,
  });
  if (verdict.result === "infected") {
    await admin.from("photos").update({ scan_status: "infected", scanned_at: new Date().toISOString(), quarantine_path: null }).eq("id", photo.id).eq("scan_status", "pending");
    await admin.storage.from(QUARANTINE).remove([photo.quarantine_path]);
    await logAudit({ ...audit, action: "photo.infected", after: { signature: verdict.signature, sha256: originalSha } });
    return { status: "infected", photoId };
  }

  // 3. Re-encode: upright, at most 2000 px, JPEG 80, no metadata; plus a thumbnail.
  let images: Awaited<ReturnType<typeof processPhoto>>;
  try {
    images = await processPhoto(original);
  } catch {
    return reject("unreadable_image", "That photo couldn't be read. Take it again.");
  }

  const base = `${photo.org_id}/${photo.property_id}/${photo.id}`;
  const fullPath = `${base}.jpg`;
  const thumbPath = `${base}-thumb.jpg`;
  for (const [path, image] of [[fullPath, images.full], [thumbPath, images.thumb]] as const) {
    const { error } = await admin.storage.from(PHOTO_BUCKET).upload(path, image.bytes, { contentType: "image/jpeg", upsert: false });
    if (error && !/exists/i.test(error.message)) {
      console.error(`photo ${photo.id}: storing ${path} failed: ${error.message}`);
      return { status: "pending", photoId, message: "The photo passed its checks but couldn't be stored yet. It will try again." };
    }
  }
  const storedSha = sha256Hex(images.full.bytes);
  const { data: updated } = await admin
    .from("photos")
    .update({
      scan_status: "clean",
      scanned_at: new Date().toISOString(),
      storage_path: fullPath,
      thumb_path: thumbPath,
      sha256: storedSha,
      width: images.full.width,
      height: images.full.height,
      size_bytes: images.full.bytes.length,
      quarantine_path: null,
    })
    .eq("id", photo.id)
    .eq("scan_status", "pending")
    .select("id");
  await admin.storage.from(QUARANTINE).remove([photo.quarantine_path]);
  if (!updated?.length) return processPendingPhoto(photoId, actorId); // another run finished first

  await logAudit({ ...audit, action: "photo.upload", after: { property_id: photo.property_id, phase: photo.phase, room: photo.room, sha256: storedSha } });
  return { status: "clean", photoId };
}

/** Scheduled job: retry pending photos; give up on uploads that never arrived after a day. */
export async function rescanPendingPhotos(): Promise<{ processed: number; abandoned: number }> {
  const admin = createAdminClient();
  const { data: pending } = await admin
    .from("photos")
    .select("id, created_at")
    .eq("scan_status", "pending")
    .lt("created_at", new Date(Date.now() - 2 * 60_000).toISOString())
    .order("created_at")
    .limit(50);
  let processed = 0;
  let abandoned = 0;
  for (const photo of pending ?? []) {
    const outcome = await processPendingPhoto(photo.id, null);
    const stale = Date.now() - Date.parse(photo.created_at) > 24 * 3_600_000;
    if (outcome.status === "pending" && stale && /hasn't arrived/.test(outcome.message)) {
      await admin.from("photos").update({ scan_status: "rejected", quarantine_path: null }).eq("id", photo.id).eq("scan_status", "pending");
      abandoned += 1;
    } else if (outcome.status !== "pending") {
      processed += 1;
    }
  }
  return { processed, abandoned };
}

// ---------------------------------------------------------------------------
// Changes (the user's session: RLS lets admins curate and crew relabel their own photos)
// ---------------------------------------------------------------------------
type Result = { ok: boolean; message: string };

export async function relabelPhoto(
  user: CurrentUser,
  photoId: string,
  label: { room: string | null; phase: PhotoPhase; altText: string | null },
): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("photos")
    .update({ room: label.room, phase: label.phase, alt_text: label.altText ?? "" })
    .eq("id", photoId)
    .select("id, org_id");
  if (error || !data?.length) {
    return { ok: false, message: error?.code === "23514" ? "A paired photo must stay Before or After. Unpair it first." : "The photo couldn't be changed." };
  }
  await logAudit({ orgId: data[0].org_id, actorId: user.id, action: "photo.relabel", entity: "photos", entityId: photoId, aal: user.aal, after: label });
  return { ok: true, message: "Saved." };
}

/** Makes this photo its property's cover (one per property). Admins only (RLS). */
export async function setCoverPhoto(user: CurrentUser, photoId: string): Promise<Result> {
  const supabase = await createClient();
  const { data: photo } = await supabase.from("photos").select("id, org_id, property_id, scan_status").eq("id", photoId).maybeSingle();
  if (!photo || photo.scan_status !== "clean") return { ok: false, message: "Only a checked photo can be the cover." };
  await supabase.from("photos").update({ is_cover: false }).eq("property_id", photo.property_id).eq("is_cover", true);
  const { data, error } = await supabase.from("photos").update({ is_cover: true }).eq("id", photoId).select("id");
  if (error || !data?.length) return { ok: false, message: "The cover couldn't be changed." };
  await logAudit({ orgId: photo.org_id, actorId: user.id, action: "photo.cover", entity: "photos", entityId: photoId, aal: user.aal, after: { property_id: photo.property_id } });
  return { ok: true, message: "Cover photo set." };
}

/** Pairs a before photo with an after photo of the same property. Admins only (RLS). */
export async function pairPhotos(user: CurrentUser, beforeId: string, afterId: string): Promise<Result> {
  const supabase = await createClient();
  const { data: photos } = await supabase.from("photos").select("id, org_id, property_id, phase, scan_status").in("id", [beforeId, afterId]);
  const before = photos?.find((p) => p.id === beforeId);
  const after = photos?.find((p) => p.id === afterId);
  if (!before || !after) return { ok: false, message: "Choose two photos." };
  if (before.phase !== "before" || after.phase !== "after") return { ok: false, message: "Choose one Before photo and one After photo." };
  if (before.property_id !== after.property_id) return { ok: false, message: "Both photos must show the same property." };
  if (before.scan_status !== "clean" || after.scan_status !== "clean") return { ok: false, message: "Both photos must have passed their checks." };
  const pairId = randomUUID();
  const { data, error } = await supabase.from("photos").update({ pair_id: pairId }).in("id", [beforeId, afterId]).select("id");
  if (error || data?.length !== 2) return { ok: false, message: "The photos couldn't be paired." };
  await logAudit({ orgId: before.org_id, actorId: user.id, action: "photo.pair", entity: "photos", entityId: beforeId, aal: user.aal, after: { pair_id: pairId, before: beforeId, after: afterId } });
  return { ok: true, message: "Before and after paired." };
}

export async function unpairPhotos(user: CurrentUser, pairId: string): Promise<Result> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("photos").update({ pair_id: null }).eq("pair_id", pairId).select("id, org_id");
  if (error || !data?.length) return { ok: false, message: "The pair couldn't be removed." };
  await logAudit({ orgId: data[0].org_id, actorId: user.id, action: "photo.unpair", entity: "photos", entityId: data[0].id, aal: user.aal, before: { pair_id: pairId } });
  return { ok: true, message: "Pair removed." };
}

/** Deletes a photo and its files. Admins only (RLS decides the row; the server removes files). */
export async function deletePhoto(user: CurrentUser, photoId: string): Promise<Result> {
  const supabase = await createClient();
  const { data: photo } = await supabase
    .from("photos")
    .select("id, org_id, property_id, phase, room, storage_path, thumb_path, quarantine_path, sha256")
    .eq("id", photoId)
    .maybeSingle();
  if (!photo) return { ok: false, message: "Photo not found." };
  const { error, count } = await supabase.from("photos").delete({ count: "exact" }).eq("id", photoId);
  if (error || !count) return { ok: false, message: "The photo couldn't be deleted." };
  const storage = createAdminClient().storage;
  const stored = [photo.storage_path, photo.thumb_path].filter((p): p is string => !!p);
  if (stored.length) await storage.from(PHOTO_BUCKET).remove(stored);
  if (photo.quarantine_path) await storage.from(QUARANTINE).remove([photo.quarantine_path]);
  await logAudit({
    orgId: photo.org_id,
    actorId: user.id,
    action: "photo.delete",
    entity: "photos",
    entityId: photoId,
    aal: user.aal,
    before: { property_id: photo.property_id, phase: photo.phase, room: photo.room, sha256: photo.sha256 },
  });
  return { ok: true, message: "Photo deleted." };
}

// ---------------------------------------------------------------------------
// Serving
// ---------------------------------------------------------------------------
export const PHOTO_LINK_TTL_SECONDS = 60;

/**
 * A 60-second signed link for a photo the user may see, or null. RLS on photos decides whether
 * the row is visible, and the link is signed with the user's own session, so the storage policy
 * (private.can_read_photo_object) must agree too.
 */
export async function createPhotoLink(photoId: string, size: "thumb" | "full"): Promise<string | null> {
  const supabase = await createClient();
  const { data: photo } = await supabase
    .from("photos")
    .select("id, scan_status, storage_path, thumb_path")
    .eq("id", photoId)
    .maybeSingle();
  if (!photo || photo.scan_status !== "clean") return null;
  const path = size === "thumb" ? photo.thumb_path : photo.storage_path;
  if (!path) return null;
  const { data: signed, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, PHOTO_LINK_TTL_SECONDS);
  if (error || !signed?.signedUrl) return null;
  return signed.signedUrl;
}
