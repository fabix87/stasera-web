// Copia dell'app sul dispositivo, per aprirla anche senza rete.
// File dell'app: prima la rete, se manca la copia. Locandine e font: la copia, se c'è.
// Le chiamate a Supabase e TMDB non passano di qui.
const CACHE = "stasera-app-20261212-10";
const IMG = "stasera-img-v1";
const CORE = ["./", "index.html", "style.css", "config.js", "app.js", "manifest.webmanifest", "icon-32.png", "icon-180.png", "icon-192.png", "icon-512.png"];
const STATIC = /^https:\/\/(image\.tmdb\.org|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("stasera-app-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (STATIC.test(req.url)) {
    e.respondWith(caches.open(IMG).then((c) => c.match(req).then((hit) => hit || fetch(req).then((r) => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }))));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(fetch(req).then((r) => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } return r; })
    .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html"))));
});
