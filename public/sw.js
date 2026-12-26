const CACHE_NAME = "travel-companion-v1";
const APP_FILES = [
  "/", "/index.html", "/styles.css", "/app.js", "/db.js", "/crypto.js",
  "/manifest.json", "/languages/es.json", "/languages/fr.json", "/languages/hi.json"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
  );
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  // App shell and downloaded language files use cache-first for offline availability.
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => {
        if (request.mode === "navigate") return caches.match("/index.html");
        return new Response("This resource is not available offline.", { status: 503 });
      });
    })
  );
});

// Background Sync is progressive enhancement; app-open/online events are the fallback.
self.addEventListener("sync", event => {
  if (event.tag === "travel-companion-sync") {
    event.waitUntil(self.clients.matchAll({ type: "window" }).then(clients => {
      clients.forEach(client => client.postMessage({ type: "SYNC_WHEN_READY" }));
    }));
  }
});