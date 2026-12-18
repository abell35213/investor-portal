/**
 * The crew app's photo upload queue. Photos are saved on the phone first (IndexedDB, see
 * queue-store.ts), then uploaded one at a time. The queue survives reloads, closing the app and a
 * dead signal: anything not finished is picked up again the next time the app runs.
 *
 * Each photo goes through three steps, all safe to repeat because the phone chooses the photo id:
 *   1. start:  the server inserts the photo row (RLS: live crew assignment) and returns a one-time
 *              upload URL. "done" means the server already has this photo.
 *   2. upload: the compressed JPEG goes straight to the quarantine bucket.
 *   3. finish: the server scans, re-encodes and stores it.
 * Network failures and passing server faults are retried with exponential backoff (2 s doubling
 * up to 5 minutes, with jitter). Refusals (access ended, file refused) stop the photo and tell
 * the crew member, who can dismiss it. This module holds no DOM or React code, so it is tested
 * with an in-memory store and fake transport.
 */
import type { PhotoPhase } from "@/lib/photos/sizing";

export type QueueStatus = "waiting" | "uploading" | "failed";

export type QueuedPhoto = {
  /** Chosen on the phone; becomes the photo's id on the server. */
  id: string;
  propertyId: string;
  propertyLabel: string;
  scopeItemId: string | null;
  phase: PhotoPhase;
  room: string | null;
  altText: string | null;
  capturedAt: string;
  blob: Blob;
  sizeBytes: number;
  attempts: number;
  /** Epoch ms; the photo is not tried before this. */
  nextAttemptAt: number;
  status: QueueStatus;
  message: string | null;
  createdAt: number;
};

export interface QueueStore {
  all(): Promise<QueuedPhoto[]>;
  put(item: QueuedPhoto): Promise<void>;
  remove(id: string): Promise<void>;
}

export type StartAnswer =
  | { ok: true; done: false; path: string; token: string }
  | { ok: true; done: true }
  | { ok: false; retryable: boolean; message: string };

/** uploaded: stored and checked. checking: the server has it, the virus check finishes later. */
export type FinishAnswer = { result: "uploaded" | "checking" | "retry" | "refused"; message: string | null };

export type UploadTransport = {
  start(item: QueuedPhoto): Promise<StartAnswer>;
  /** Throws on any failure (offline, timeout, storage error). */
  upload(path: string, token: string, blob: Blob): Promise<void>;
  finish(id: string): Promise<FinishAnswer>;
};

export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_MAX_MS = 5 * 60_000;

/** Delay before the next try after `attempts` failures: 2 s, 4 s, 8 s ... capped at 5 min, ±20% jitter. */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const n = Math.max(1, attempts);
  const raw = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(n - 1, 20));
  const jitter = 0.8 + random() * 0.4;
  return Math.round(Math.min(BACKOFF_MAX_MS, raw * jitter));
}

export type QueueSnapshot = {
  waiting: number;
  uploading: number;
  failed: QueuedPhoto[];
  /** Earliest next try of a waiting photo (epoch ms), or null. */
  nextAttemptAt: number | null;
  /** Photos finished since this queue started (uploaded or handed to the server for checking). */
  sent: number;
  /** Photos handed over whose virus check is still running on the server. */
  checking: number;
};

export type QueueOptions = {
  now?: () => number;
  random?: () => number;
  /** Schedules the next run; returns a cancel function. Defaults to setTimeout. */
  setTimer?: (fn: () => void, ms: number) => () => void;
};

type Outcome = "sent" | "checking" | "retry" | "failed";

export class UploadQueue {
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => () => void;
  private running: Promise<void> | null = null;
  private cancelTimer: (() => void) | null = null;
  private listeners = new Set<(s: QueueSnapshot) => void>();
  private sent = 0;
  private checking = 0;
  private recovered = false;

  constructor(
    private readonly store: QueueStore,
    private readonly transport: UploadTransport,
    opts: QueueOptions = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.random = opts.random ?? Math.random;
    this.setTimer =
      opts.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      });
  }

  subscribe(listener: (s: QueueSnapshot) => void): () => void {
    this.listeners.add(listener);
    void this.snapshot().then(listener);
    return () => this.listeners.delete(listener);
  }

  async snapshot(): Promise<QueueSnapshot> {
    const items = await this.store.all();
    const waiting = items.filter((i) => i.status === "waiting");
    return {
      waiting: waiting.length,
      uploading: items.filter((i) => i.status === "uploading").length,
      failed: items.filter((i) => i.status === "failed").sort((a, b) => a.createdAt - b.createdAt),
      nextAttemptAt: waiting.length ? Math.min(...waiting.map((i) => i.nextAttemptAt)) : null,
      sent: this.sent,
      checking: this.checking,
    };
  }

  private async notify() {
    if (this.listeners.size === 0) return;
    const s = await this.snapshot();
    for (const l of this.listeners) l(s);
  }

  /** Saves photos on the phone and starts uploading. */
  async enqueue(photos: Omit<QueuedPhoto, "attempts" | "nextAttemptAt" | "status" | "message" | "createdAt">[]): Promise<void> {
    const at = this.now();
    for (const [i, p] of photos.entries()) {
      await this.store.put({ ...p, attempts: 0, nextAttemptAt: at, status: "waiting", message: null, createdAt: at + i });
    }
    await this.notify();
    void this.run();
  }

  /** Tries every waiting photo now (the app came back online or to the foreground). */
  async kick(): Promise<void> {
    const at = this.now();
    for (const item of await this.store.all()) {
      if (item.status === "waiting" && item.nextAttemptAt > at) await this.store.put({ ...item, nextAttemptAt: at });
    }
    void this.run();
  }

  /** Removes a failed photo from the phone. */
  async dismiss(id: string): Promise<void> {
    await this.store.remove(id);
    await this.notify();
  }

  /** Puts a failed photo back in line (the crew member asked to try again). */
  async retry(id: string): Promise<void> {
    const item = (await this.store.all()).find((i) => i.id === id);
    if (!item) return;
    await this.store.put({ ...item, status: "waiting", message: null, attempts: 0, nextAttemptAt: this.now() });
    await this.notify();
    void this.run();
  }

  /** Uploads every due photo, one at a time, then sleeps until the next one is due. */
  run(): Promise<void> {
    if (!this.running) {
      this.running = this.drain().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  /** Stops the timer (the page is going away). Saved photos stay on the phone. */
  stop(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
  }

  private async drain(): Promise<void> {
    this.stop();
    if (!this.recovered) {
      // A photo left "uploading" was interrupted (reload, app closed): it goes back in line.
      for (const item of await this.store.all()) {
        if (item.status === "uploading") await this.store.put({ ...item, status: "waiting", nextAttemptAt: this.now() });
      }
      this.recovered = true;
    }
    for (;;) {
      const items = await this.store.all();
      const due = items
        .filter((i) => i.status === "waiting" && i.nextAttemptAt <= this.now())
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!due) {
        const next = items.filter((i) => i.status === "waiting").map((i) => i.nextAttemptAt);
        if (next.length) {
          const wait = Math.max(0, Math.min(...next) - this.now());
          this.cancelTimer = this.setTimer(() => void this.run(), wait);
        }
        await this.notify();
        return;
      }
      await this.store.put({ ...due, status: "uploading" });
      await this.notify();
      const outcome = await this.send(due);
      await this.settle(due, outcome);
    }
  }

  private async send(item: QueuedPhoto): Promise<{ kind: Outcome; message: string | null }> {
    try {
      const started = await this.transport.start(item);
      if (!started.ok) return { kind: started.retryable ? "retry" : "failed", message: started.message };
      if (started.done) return { kind: "sent", message: null };
      await this.transport.upload(started.path, started.token, item.blob);
      const finished = await this.transport.finish(item.id);
      switch (finished.result) {
        case "uploaded":
          return { kind: "sent", message: null };
        case "checking":
          return { kind: "checking", message: finished.message };
        case "retry":
          return { kind: "retry", message: finished.message };
        default:
          return { kind: "failed", message: finished.message ?? "This photo was refused. Take it again." };
      }
    } catch {
      // Offline, timed out, or the server didn't answer: try again later.
      return { kind: "retry", message: "Waiting for a signal." };
    }
  }

  private async settle(item: QueuedPhoto, outcome: { kind: Outcome; message: string | null }) {
    switch (outcome.kind) {
      case "sent":
      case "checking":
        await this.store.remove(item.id);
        this.sent += 1;
        if (outcome.kind === "checking") this.checking += 1;
        break;
      case "failed":
        await this.store.put({ ...item, status: "failed", message: outcome.message });
        break;
      case "retry": {
        const attempts = item.attempts + 1;
        await this.store.put({
          ...item,
          status: "waiting",
          attempts,
          message: outcome.message,
          nextAttemptAt: this.now() + backoffMs(attempts, this.random),
        });
        break;
      }
    }
  }
}

/** In-memory store, for tests and browsers without IndexedDB (photos then last until a reload). */
export class MemoryQueueStore implements QueueStore {
  private items = new Map<string, QueuedPhoto>();
  async all() {
    return [...this.items.values()].map((i) => ({ ...i }));
  }
  async put(item: QueuedPhoto) {
    this.items.set(item.id, { ...item });
  }
  async remove(id: string) {
    this.items.delete(id);
  }
}
