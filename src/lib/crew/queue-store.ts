/**
 * IndexedDB storage for the crew upload queue, so photos survive reloads, closing the app and a
 * dead signal. Browser only. The photos stay on this phone until the server has them; they hold
 * no location data (the camera's EXIF is dropped during compression, see compress.ts).
 */
import { MemoryQueueStore, type QueuedPhoto, type QueueStore } from "./upload-queue";

const DB_NAME = "crew-uploads";
const DB_VERSION = 1;
const STORE = "photos";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class IndexedDbQueueStore implements QueueStore {
  private db: Promise<IDBDatabase> | null = null;

  private async store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    this.db ??= openDb();
    return (await this.db).transaction(STORE, mode).objectStore(STORE);
  }

  async all(): Promise<QueuedPhoto[]> {
    return request((await this.store("readonly")).getAll() as IDBRequest<QueuedPhoto[]>);
  }

  async put(item: QueuedPhoto): Promise<void> {
    await request((await this.store("readwrite")).put(item));
  }

  async remove(id: string): Promise<void> {
    await request((await this.store("readwrite")).delete(id));
  }
}

/** IndexedDB when the browser has it (private modes may not), else memory. */
export async function openQueueStore(): Promise<{ store: QueueStore; persistent: boolean }> {
  if (typeof indexedDB !== "undefined") {
    try {
      const store = new IndexedDbQueueStore();
      await store.all();
      // Ask the browser not to evict the queued photos under storage pressure.
      void navigator.storage?.persist?.().catch(() => undefined);
      return { store, persistent: true };
    } catch {
      // fall through
    }
  }
  return { store: new MemoryQueueStore(), persistent: false };
}
