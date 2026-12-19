"use client";

import { CloudOff, CloudUpload, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { finishPhotoUploadAction, startPhotoUploadAction } from "@/app/(app)/crew/actions";
import { Button } from "@/components/ui/button";
import { openQueueStore } from "@/lib/crew/queue-store";
import { UploadQueue, type QueuedPhoto, type QueueSnapshot, type UploadTransport } from "@/lib/crew/upload-queue";
import { PHASE_LABEL } from "@/lib/photos/sizing";
import { createClient } from "@/lib/supabase/client";

type NewPhoto = Parameters<UploadQueue["enqueue"]>[0][number];

type QueueContextValue = {
  ready: boolean;
  /** false: this browser can't keep photos across a reload (no IndexedDB). */
  persistent: boolean;
  snapshot: QueueSnapshot | null;
  enqueue: (photos: NewPhoto[]) => Promise<void>;
};

const QueueContext = createContext<QueueContextValue | null>(null);

export function useUploadQueue(): QueueContextValue {
  const value = useContext(QueueContext);
  if (!value) throw new Error("useUploadQueue must be used inside UploadQueueProvider");
  return value;
}

const transport: UploadTransport = {
  start: (item) =>
    startPhotoUploadAction({
      photoId: item.id,
      propertyId: item.propertyId,
      scopeItemId: item.scopeItemId,
      phase: item.phase,
      room: item.room,
      altText: item.altText,
      capturedAt: item.capturedAt,
      sizeBytes: item.sizeBytes,
    }),
  async upload(path, token, blob) {
    const { error } = await createClient().storage.from("quarantine").uploadToSignedUrl(path, token, blob, { contentType: "image/jpeg" });
    if (error) throw error;
  },
  finish: (id) => finishPhotoUploadAction(id),
};

/**
 * Holds the crew app's upload queue for every crew screen: photos are saved on the phone, uploaded
 * one at a time and retried on a weak signal, also after a reload. A status bar shows what is
 * waiting; changes are announced politely to screen readers.
 */
export function UploadQueueProvider({ children }: { children: React.ReactNode }) {
  const queueRef = useRef<UploadQueue | null>(null);
  const [ready, setReady] = useState(false);
  const [persistent, setPersistent] = useState(true);
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void openQueueStore().then(({ store, persistent: keeps }) => {
      if (cancelled) return;
      const queue = new UploadQueue(store, transport);
      queueRef.current = queue;
      unsubscribe = queue.subscribe(setSnapshot);
      setPersistent(keeps);
      setReady(true);
      void queue.kick(); // anything left from an earlier visit
    });
    const wake = () => {
      if (document.visibilityState === "visible") void queueRef.current?.kick();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    // The installable app's service worker: offline page only, never caches signed-in pages.
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe?.();
      queueRef.current?.stop();
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, []);

  const enqueue = useCallback(async (photos: NewPhoto[]) => {
    if (!queueRef.current) throw new Error("The upload queue isn't ready yet.");
    await queueRef.current.enqueue(photos);
  }, []);

  const value = useMemo(() => ({ ready, persistent, snapshot, enqueue }), [ready, persistent, snapshot, enqueue]);

  return (
    <QueueContext.Provider value={value}>
      <QueueStatus snapshot={snapshot} persistent={persistent} queue={queueRef} />
      {children}
    </QueueContext.Provider>
  );
}

/** The current time, ticking while active. 0 until mounted: the clock is read only in the browser. */
function useNow(intervalMs: number, active: boolean): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [intervalMs, active]);
  return now;
}

function QueueStatus({
  snapshot,
  persistent,
  queue,
}: {
  snapshot: QueueSnapshot | null;
  persistent: boolean;
  queue: React.RefObject<UploadQueue | null>;
}) {
  const pending = (snapshot?.waiting ?? 0) + (snapshot?.uploading ?? 0);
  const now = useNow(1000, pending > 0);
  if (!snapshot) return null;

  const retryIn = now && snapshot.nextAttemptAt && snapshot.uploading === 0 ? Math.max(0, Math.ceil((snapshot.nextAttemptAt - now) / 1000)) : 0;
  let line: string | null = null;
  if (pending > 0) {
    line = `${pending} photo${pending === 1 ? "" : "s"} waiting to upload`;
    if (snapshot.uploading > 0) line += " · uploading now";
    else if (retryIn > 0) line += ` · trying again in ${retryIn} s`;
  } else if (snapshot.sent > 0) {
    line = `All photos uploaded (${snapshot.sent} this visit)`;
    if (snapshot.checking > 0) line += `. ${snapshot.checking} still being checked for viruses; they appear once they pass.`;
  }
  // The live region announces only the coarse state, not every countdown second.
  const announce =
    pending > 0 ? `${pending} photo${pending === 1 ? "" : "s"} waiting to upload` : snapshot.sent > 0 ? "All photos uploaded" : "";

  return (
    <section aria-label="Photo uploads" className="flex flex-col gap-3">
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      {line && (
        <div className="flex items-center gap-2 rounded-md border bg-muted px-3 py-2 text-sm" data-testid="upload-status">
          {pending > 0 ? (
            snapshot.uploading > 0 ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <CloudOff className="size-4" aria-hidden="true" />
            )
          ) : (
            <CloudUpload className="size-4" aria-hidden="true" />
          )}
          <span>{line}</span>
        </div>
      )}
      {!persistent && pending > 0 && (
        <p className="text-sm text-muted-foreground">This browser can&apos;t keep photos if the page closes. Keep it open until uploads finish.</p>
      )}
      {snapshot.failed.length > 0 && (
        <div className="flex flex-col gap-2 rounded-md border border-destructive/50 p-3" role="alert">
          <p className="text-sm font-medium">
            {snapshot.failed.length} photo{snapshot.failed.length === 1 ? "" : "s"} couldn&apos;t be uploaded
          </p>
          <ul className="flex flex-col gap-2">
            {snapshot.failed.map((f) => (
              <FailedPhoto key={f.id} photo={f} queue={queue} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function FailedPhoto({ photo, queue }: { photo: QueuedPhoto; queue: React.RefObject<UploadQueue | null> }) {
  const label = `${PHASE_LABEL[photo.phase]} photo${photo.room ? `, ${photo.room}` : ""}, ${photo.propertyLabel}`;
  return (
    <li className="flex flex-col gap-2 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-medium">{label}</p>
        {photo.message && <p className="text-muted-foreground">{photo.message}</p>}
      </div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => void queue.current?.retry(photo.id)} aria-label={`Try again: ${label}`}>
          <RotateCcw aria-hidden="true" /> Try again
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => void queue.current?.dismiss(photo.id)} aria-label={`Remove from this phone: ${label}`}>
          <Trash2 aria-hidden="true" /> Remove
        </Button>
      </div>
    </li>
  );
}
