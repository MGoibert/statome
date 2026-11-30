const CACHE_NAME = "statome-pwa-v67";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=67",
  "/shared/taxonomy.js?v=67",
  "/shared/utils.js?v=67",
  "/app.js?v=67",
  "/views/reading.js?v=67",
  "/views/library.js?v=67",
  "/views/add-book.js?v=67",
  "/views/stats.js?v=67",
  "/views/book-modal.js?v=67",
  "/views/account-auth.js?v=67",
  "/export-cards.js?v=67",
  "/csv-import.js?v=67",
  "/manifest.json",
  "/logo.png?v=67",
  "/logo-512.png?v=67"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api")) {
    return;
  }

  const isHtmlNav = event.request.mode === "navigate" || url.pathname === "/" || url.pathname === "/index.html";
  const isImmutableAsset = url.searchParams.has("v") || url.pathname.endsWith(".wasm") || url.pathname === "/logo.png";

  // 1. Cache-First pour les assets versionnés (?v=54) et binaires WASM -> démarrage instantané même hors-ligne
  if (isImmutableAsset && !isHtmlNav) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        });
      })
    );
    return;
  }

  // 2. Network-First pour la page HTML principale afin de récupérer immédiatement les mises à jour
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then((r) => r || caches.match("/index.html")))
  );
});
