const CACHE_NAME = "statome-pwa-dev";
const STATIC_ASSETS = [
  "/",
  "/index.html",
  "/styles.css?v=dev",
  "/shared/taxonomy.js?v=dev",
  "/shared/text.js?v=dev",
  "/shared/utils.js?v=dev",
  "/shared/ui.js?v=dev",
  "/shared/series.js?v=dev",
  "/shared/share-list.js?v=dev",
  "/shared/dna.js?v=dev",
  "/shared/gaming.js?v=dev",
  "/shared/wrapup.js?v=dev",
  "/shared/charts.js?v=dev",
  "/shared/a11y.js?v=dev",
  "/app.js?v=dev",
  "/views/onboarding.js?v=dev",
  "/views/reading.js?v=dev",
  "/views/library.js?v=dev",
  "/views/library-share.js?v=dev",
  "/views/add-book.js?v=dev",
  "/views/scanner.js?v=dev",
  "/views/add-search.js?v=dev",
  "/views/stats.js?v=dev",
  "/views/book-modal.js?v=dev",
  "/views/book-sessions.js?v=dev",
  "/views/book-summary.js?v=dev",
  "/views/book-volumes.js?v=dev",
  "/views/account-auth.js?v=dev",
  "/export-cards.js?v=dev",
  "/story-wrapup.js?v=dev",
  "/csv-import.js?v=dev",
  "/manifest.json",
  "/logo.png?v=dev",
  "/logo-512.png?v=dev"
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
