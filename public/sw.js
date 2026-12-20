const SHELL_CACHE = "web-cal-shell-v2";
const API_CACHE = "web-cal-api-v1";
const CURRENT_CACHES = [SHELL_CACHE, API_CACHE];
const OFFLINE_URL = "/";

self.addEventListener("install", (event) => {
  // No skipWaiting() here: a new SW stays "waiting" until the page explicitly tells it
  // to take over (see the "message" listener below) — the page controls when, so the user
  // gets a "new version available" prompt instead of the app silently swapping under them.
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.add(OFFLINE_URL)));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !CURRENT_CACHES.includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

/** Cache-first-to-respond, always-refetch-in-background: serves `request` from `cacheName`
 *  immediately if present, while a network fetch updates the cache for next time. Falls back
 *  to `fallbackUrl` (if given) only when there's nothing cached for `request` either. */
function staleWhileRevalidate(request, cacheName, fallbackUrl) {
  return caches.open(cacheName).then(async (cache) => {
    const cached = await cache.match(request);
    const networkFetch = fetch(request)
      .then((response) => {
        if (response.ok) cache.put(request, response.clone());
        return response;
      })
      .catch(() => cached ?? (fallbackUrl ? cache.match(fallbackUrl) : undefined));

    return cached ?? networkFetch;
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Cross-origin (ICS/CalDAV sources, the user's own proxyUrl): always hit the network so
  // events stay live and never resolve to stale cached data from here.
  if (url.origin !== self.location.origin) return;

  // GET /api/events is same-origin and already served from the server's own 5-minute
  // snapshot (never a live remote fetch) — safe to cache here too, so a reload while offline
  // still shows the last-known events instead of nothing.
  if (url.pathname === "/api/events") {
    event.respondWith(staleWhileRevalidate(request, API_CACHE));
    return;
  }

  // Every other /api/* route (auth, admin, settings, the ICS proxy itself) must always be
  // live — never served from cache.
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(staleWhileRevalidate(request, SHELL_CACHE, OFFLINE_URL));
});
