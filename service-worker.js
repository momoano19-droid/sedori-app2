const CACHE_NAME = "sedori-v199-store-insights-score";

const STATIC_URLS = [
  "./",
  "./index.html",
  "./report.html",
  "./manifest.json",
  "./css/style.css?v=store-insights4",
  "./js/app.js?v=store-insights4",
  "./js/report.js?v=store-insights1",
  "./js/store-insights.js?v=4",
  "./js/utils.js?v=store-insights1",
  "./js/storage.js?v=store-insights1",
  "./js/features.js?v=store-insights1",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.map(key => {
        if (key !== CACHE_NAME) {
          return caches.delete(key);
        }
        return Promise.resolve();
      })
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isLeafletCdn = url.href.includes("unpkg.com/leaflet@1.9.4");

  if (!isSameOrigin && !isLeafletCdn) return;

  if (event.request.mode === "navigate") {
    event.respondWith(networkFirstPage(event.request));
    return;
  }

  event.respondWith(staleWhileRevalidateAsset(event.request));
});

async function networkFirstPage(request) {
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, fresh.clone());
    }
    return fresh;
  } catch (error) {
    const cached = await caches.match(request);
    if (cached) return cached;

    const fallback = await caches.match("./index.html");
    if (fallback) return fallback;

    throw error;
  }
}

async function staleWhileRevalidateAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const networkPromise = fetch(request)
    .then(response => {
      if (response && response.ok) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    networkPromise.catch(() => null);
    return cached;
  }

  const networkResponse = await networkPromise;
  if (networkResponse) return networkResponse;

  if (request.mode === "navigate") {
    const fallback = await caches.match("./index.html");
    if (fallback) return fallback;
  }

  return new Response("Offline", {
    status: 503,
    statusText: "Offline"
  });
}
