/* Amy's offline copy (made by make-sw.py, don't edit by hand).
   After one visit the whole app is on the phone, so it opens even with bad or no Wi-Fi.
   The page itself always tries the network first (3 s), so a new version shows up as soon as it's online. */
const VERSION = "cccc95ed7c", SHELL = "amy-shell-" + VERSION, MEDIA = "amy-media";
const FILES = [
"./",
"amy.css",
"amy.js",
"prefs/bank.js",
"prefs/engine.js",
"manifest.webmanifest",
"amy3d.js?v=2026-12-07-223314",
"match.js?v=2026-12-06b",
"data/events.json?v=2026-12-07-cool2",
"acts.js?v=2026-12-07-215844",
"rex.js?v=2026-12-07-223314",
"mascot/amy.glb?v=2026-12-06-greet",
"mascot/amy-rex.glb?v=2026-12-07-pro3",
"vendor/supabase-2.120.0.js",
"vendor/three.module.min.js",
"vendor/addons/environments/RoomEnvironment.js",
"vendor/addons/utils/BufferGeometryUtils.js",
"vendor/addons/utils/SkeletonUtils.js",
"vendor/addons/loaders/GLTFLoader.js",
"mascot/completed.webp",
"mascot/idea.webp",
"mascot/idle.webp",
"mascot/research.webp",
"mascot/result.webp",
"mascot/welcome.webp",
"img/acoustic.jpg",
"img/bar.jpg",
"img/improv.jpg",
"img/jazz.jpg",
"img/laugh.jpg",
"img/launch.jpg",
"img/museum.jpg",
"img/mystery.jpg",
"img/orchestra.jpg",
"img/rooftop.jpg",
"img/songwriter.jpg",
"img/standup.jpg",
"img/sushi.jpg",
"img/trivia.jpg",
"img/trumpet.jpg",
"img/wine.jpg",
"icon.svg",
"icon-180.png",
"icon-192.png",
"icon-512.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(SHELL).then(c => Promise.allSettled(FILES.map(u => c.add(new Request(u, { cache: "reload" }))))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("amy-shell-") && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);
async function page(req) {                       // the page: fresh when the network answers within 3 s, else the saved copy
  const c = await caches.open(SHELL);
  try { const r = await timeout(fetch(req), 3000); if (r.ok) c.put("./", r.clone()); return r }
  catch (e) { return (await c.match("./")) || Response.error() }
}
async function saved(req, name) {                // app files and photos: the saved copy, else the network (and keep it)
  const hit = await caches.match(req, { ignoreVary: true }); if (hit) return hit;
  const r = await fetch(req); if (r.ok || r.type === "opaque") (await caches.open(name)).put(req, r.clone()); return r;
}
async function fresh(req) {                      // fonts: the saved copy right away, refreshed in the background
  const c = await caches.open(MEDIA), hit = await c.match(req);
  const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r }).catch(() => hit);
  return hit || net;
}
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (req.mode === "navigate") return e.respondWith(page(req));
  if (u.origin === location.origin) return e.respondWith(saved(req, u.pathname.includes("/data/img/") ? MEDIA : SHELL));
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return e.respondWith(fresh(req));
  if (req.destination === "image") return e.respondWith(saved(req, MEDIA).catch(() => Response.error()));
});
