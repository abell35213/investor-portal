/**
 * The crew upload queue: retries on a weak signal, stops on refusals, never double-uploads,
 * and survives a reload (a new queue over the same store finishes what the old one left).
 */
import { describe, expect, it, vi } from "vitest";

import {
  backoffMs,
  BACKOFF_MAX_MS,
  MemoryQueueStore,
  UploadQueue,
  type FinishAnswer,
  type QueuedPhoto,
  type StartAnswer,
  type UploadTransport,
} from "@/lib/crew/upload-queue";

function photo(id: string): Omit<QueuedPhoto, "attempts" | "nextAttemptAt" | "status" | "message" | "createdAt"> {
  return {
    id,
    propertyId: "p1",
    propertyLabel: "418 Camellia Dr",
    scopeItemId: null,
    phase: "before",
    room: "Kitchen",
    altText: null,
    capturedAt: "2026-12-18T10:00:00Z",
    blob: new Blob(["jpeg"], { type: "image/jpeg" }),
    sizeBytes: 4,
  };
}

/** A fake server and network. */
function fakeTransport(opts: { offline?: () => boolean; start?: (id: string) => StartAnswer; finish?: (id: string) => FinishAnswer } = {}) {
  const uploaded: string[] = [];
  const startCalls: string[] = [];
  const transport: UploadTransport = {
    async start(item) {
      if (opts.offline?.()) throw new TypeError("Failed to fetch");
      startCalls.push(item.id);
      return opts.start?.(item.id) ?? { ok: true, done: false, path: `photos/org/${item.id}`, token: "t" };
    },
    async upload(path) {
      if (opts.offline?.()) throw new TypeError("Failed to fetch");
      uploaded.push(path);
    },
    async finish(id) {
      if (opts.offline?.()) throw new TypeError("Failed to fetch");
      return opts.finish?.(id) ?? { result: "uploaded", message: null };
    },
  };
  return { transport, uploaded, startCalls };
}

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

const noTimer = () => () => undefined;

describe("backoff", () => {
  it("doubles from 2 seconds and stops at 5 minutes", () => {
    const mid = () => 0.5; // no jitter
    expect([1, 2, 3, 4].map((n) => backoffMs(n, mid))).toEqual([2_000, 4_000, 8_000, 16_000]);
    expect(backoffMs(20, mid)).toBe(BACKOFF_MAX_MS);
    expect(backoffMs(1000, mid)).toBe(BACKOFF_MAX_MS);
  });

  it("adds up to 20% jitter either way, never above the cap", () => {
    expect(backoffMs(1, () => 0)).toBe(1_600);
    expect(backoffMs(1, () => 0.999999)).toBe(2_400);
    expect(backoffMs(30, () => 0.999999)).toBe(BACKOFF_MAX_MS);
  });
});

describe("upload queue", () => {
  it("uploads queued photos in order and empties the queue", async () => {
    const store = new MemoryQueueStore();
    const { transport, uploaded } = fakeTransport();
    const queue = new UploadQueue(store, transport, { setTimer: noTimer });
    await queue.enqueue([photo("a"), photo("b")]);
    await queue.run();
    expect(uploaded).toEqual(["photos/org/a", "photos/org/b"]);
    expect(await store.all()).toEqual([]);
    expect((await queue.snapshot()).sent).toBe(2);
  });

  it("keeps photos on a dead signal and retries them later with backoff", async () => {
    const store = new MemoryQueueStore();
    let offline = true;
    const c = clock();
    const timers: number[] = [];
    const { transport, uploaded } = fakeTransport({ offline: () => offline });
    const queue = new UploadQueue(store, transport, {
      now: c.now,
      random: () => 0.5,
      setTimer: (_fn, ms) => {
        timers.push(ms);
        return () => undefined;
      },
    });
    await queue.enqueue([photo("a")]);
    await queue.run();
    let [item] = await store.all();
    expect(item).toMatchObject({ status: "waiting", attempts: 1, nextAttemptAt: c.now() + 2_000 });
    expect(timers.at(-1)).toBe(2_000);

    // Still offline at the next try: the wait doubles.
    c.advance(2_000);
    await queue.run();
    [item] = await store.all();
    expect(item).toMatchObject({ attempts: 2, nextAttemptAt: c.now() + 4_000 });

    // Back online: not due yet, so nothing happens until the wait passes or the app kicks it.
    offline = false;
    await queue.run();
    expect(uploaded).toEqual([]);
    await queue.kick();
    await queue.run();
    expect(uploaded).toEqual(["photos/org/a"]);
    expect(await store.all()).toEqual([]);
  });

  it("survives a reload: a new queue over the same store finishes the work", async () => {
    const store = new MemoryQueueStore();
    // First page load: the signal drops after the first photo.
    let offline = false;
    const first = fakeTransport({ offline: () => offline });
    const queue1 = new UploadQueue(store, first.transport, { setTimer: noTimer });
    await queue1.enqueue([photo("a")]);
    await queue1.run();
    offline = true;
    await queue1.enqueue([photo("b"), photo("c")]);
    await queue1.run();
    queue1.stop();
    expect((await store.all()).map((i) => i.id).sort()).toEqual(["b", "c"]);

    // A photo caught mid-upload when the page went away is left marked "uploading".
    const [b] = (await store.all()).filter((i) => i.id === "b");
    await store.put({ ...b, status: "uploading" });

    // Reload: a fresh queue, the same saved photos, a signal again.
    const second = fakeTransport();
    const queue2 = new UploadQueue(store, second.transport, { setTimer: noTimer });
    await queue2.kick();
    await queue2.run();
    expect(second.uploaded).toEqual(["photos/org/b", "photos/org/c"]);
    expect(await store.all()).toEqual([]);
  });

  it("stops on a refusal (access ended) and keeps the photo for the crew member to dismiss", async () => {
    const store = new MemoryQueueStore();
    const { transport, uploaded } = fakeTransport({
      start: () => ({ ok: false, retryable: false, message: "You can no longer upload to this property." }),
    });
    const queue = new UploadQueue(store, transport, { setTimer: noTimer });
    await queue.enqueue([photo("a")]);
    await queue.run();
    const snap = await queue.snapshot();
    expect(snap.failed.map((f) => [f.id, f.message])).toEqual([["a", "You can no longer upload to this property."]]);
    expect(snap.waiting).toBe(0);
    expect(uploaded).toEqual([]);

    // A failed photo is never retried by itself.
    await queue.kick();
    await queue.run();
    expect((await queue.snapshot()).failed).toHaveLength(1);

    await queue.dismiss("a");
    expect(await store.all()).toEqual([]);
  });

  it("retries a passing server fault but not a refused file", async () => {
    const store = new MemoryQueueStore();
    const answers: Record<string, FinishAnswer> = {
      a: { result: "retry", message: "The photo hasn't arrived yet." },
      b: { result: "refused", message: "That file isn't a photo." },
      c: { result: "checking", message: "Waiting for its virus check." },
    };
    const { transport } = fakeTransport({ finish: (id) => answers[id] });
    const queue = new UploadQueue(store, transport, { setTimer: noTimer });
    await queue.enqueue([photo("a"), photo("b"), photo("c")]);
    await queue.run();
    const byId = Object.fromEntries((await store.all()).map((i) => [i.id, i.status]));
    expect(byId).toEqual({ a: "waiting", b: "failed" });
    const snap = await queue.snapshot();
    expect(snap.sent).toBe(1);
    expect(snap.checking).toBe(1);
  });

  it("does not upload twice when the server already has the photo", async () => {
    const store = new MemoryQueueStore();
    const { transport, uploaded, startCalls } = fakeTransport({ start: () => ({ ok: true, done: true }) });
    const queue = new UploadQueue(store, transport, { setTimer: noTimer });
    await queue.enqueue([photo("a")]);
    await queue.run();
    expect(startCalls).toEqual(["a"]);
    expect(uploaded).toEqual([]);
    expect(await store.all()).toEqual([]);
  });

  it("runs one upload at a time even when asked twice", async () => {
    const store = new MemoryQueueStore();
    let inFlight = 0;
    let maxInFlight = 0;
    const transport: UploadTransport = {
      async start(item) {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 1));
        inFlight -= 1;
        return { ok: true, done: false, path: item.id, token: "t" };
      },
      upload: vi.fn(async () => undefined),
      finish: async () => ({ result: "uploaded", message: null }),
    };
    const queue = new UploadQueue(store, transport, { setTimer: noTimer });
    await queue.enqueue([photo("a"), photo("b"), photo("c")]);
    await Promise.all([queue.run(), queue.run(), queue.kick()]);
    await queue.run();
    expect(maxInFlight).toBe(1);
    expect(transport.upload).toHaveBeenCalledTimes(3);
  });

  it("lets the crew member try a failed photo again", async () => {
    const store = new MemoryQueueStore();
    let refuse = true;
    const { transport, uploaded } = fakeTransport({
      start: (id) => (refuse ? { ok: false, retryable: false, message: "no" } : { ok: true, done: false, path: id, token: "t" }),
    });
    const queue = new UploadQueue(store, transport, { setTimer: noTimer });
    await queue.enqueue([photo("a")]);
    await queue.run();
    refuse = false;
    await queue.retry("a");
    await queue.run();
    expect(uploaded).toEqual(["a"]);
  });
});
