/* EximFlow service worker: offline app shell + web push (approvals, deadlines).
 * - Static build assets and brand images: cache first (they are content-hashed or versioned).
 * - Navigations can contain private data. Never store them or replay them across sessions.
 * - API calls are never cached here (TanStack Query owns data freshness).
 */
const STATIC = "ef-shell-v2-static";
const RETIRED = new Set(["ef-shell-v1-static", "ef-shell-v1-pages"]);
const PRECACHE = ["/offline.html", "/brand/eximflow-mark.png", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  // A redirect to sign-in must fail installation, never replace the offline document.
  const requests = PRECACHE.map((path) => new Request(new URL(path, self.location.origin), { redirect: "error", cache: "reload" }));
  event.waitUntil(caches.open(STATIC).then((cache) => cache.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => RETIRED.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.open(STATIC).then((cache) => cache.match("/offline.html"))));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && !res.redirected && !res.headers.get("content-type")?.toLowerCase().includes("text/html") && !/private|no-store/i.test(res.headers.get("cache-control") ?? "")) {
          await cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      }),
    );
  }
});

/* Only addresses inside the app may be opened from a notification: a pushed payload never sends people elsewhere.
 * The URL parser decides (it drops tabs and line breaks, so string checks on the first characters are not enough). */
function inAppUrl(value) {
  if (typeof value !== "string") return "/";
  try {
    const u = new URL(value, self.location.origin);
    return u.origin === self.location.origin ? u.pathname + u.search + u.hash : "/";
  } catch (e) {
    return "/";
  }
}

self.addEventListener("push", (event) => {
  if (!event.data) return;
  let data = {};
  try {
    data = event.data.json();
  } catch {
    data = { title: "EximFlow", body: event.data.text() };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "EximFlow", {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      tag: data.tag,
      data: { url: inAppUrl(data.url) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = inAppUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ("focus" in w) {
          w.navigate(url);
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
