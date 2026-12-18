/*
 * Service worker for the installable app (crew phones mostly). It does one thing: when a page
 * can't load because there is no signal, it shows /offline.html instead of the browser's error.
 *
 * It never caches signed-in pages, API answers or photos: every request except the offline page
 * itself goes to the network untouched. Queued crew photos live in IndexedDB (see
 * src/lib/crew/queue-store.ts), not here, and upload when a crew page is open again.
 */
const CACHE = "offline-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(OFFLINE_URL, { cache: "reload" }))));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return; // everything else: straight to the network
  event.respondWith(
    fetch(event.request).catch(async () => (await caches.match(OFFLINE_URL)) ?? Response.error()),
  );
});
