"""Writes sw.js, the app's offline copy, for the files in ROOT (default: this folder).
Run it after changing versions or files, before publishing:  python3 make-sw.py [ROOT]
It lists every file the app needs to open with no network, with the exact ?v= versions the page asks for."""
import os, re, sys, hashlib, json

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
rd = lambda p: open(os.path.join(ROOT, p), encoding="utf-8").read()
index, amy3d, rex = rd("index.html"), rd("amy3d.js"), rd("rex.js")

ver = lambda text, name: re.search(re.escape(name) + r"\?v=([^\"'`]+)", text).group(1)
model = re.search(r'MODEL_VERSION\s*=\s*"([^"]+)"', amy3d).group(1)
urls = ["./", "amy.css", "amy.js", "prefs/bank.js", "prefs/engine.js", "manifest.webmanifest",
        "amy3d.js?v=" + ver(index, "amy3d.js"), "match.js?v=" + ver(index, "match.js"), "data/events.json?v=" + ver(index, "data/events.json"),
        "acts.js?v=" + ver(amy3d, "acts.js"), "rex.js?v=" + ver(amy3d, "rex.js"), "mascot/amy.glb?v=" + model,
        "mascot/amy-rex.glb?v=" + re.search(r'REX_VERSION\s*=\s*"([^"]+)"', rex).group(1)]
urls += re.findall(r'<script src="(vendor/[^"]+)"', index)
for folder, ext in [("vendor", ".js"), ("mascot", ".webp"), ("img", ".jpg")]:
    for dirpath, _, files in os.walk(os.path.join(ROOT, folder)):
        for f in sorted(files):
            if f.endswith(ext):
                urls.append(os.path.relpath(os.path.join(dirpath, f), ROOT).replace(os.sep, "/"))
urls += [f for f in ["icon.svg", "icon-180.png", "icon-192.png", "icon-512.png"] if os.path.exists(os.path.join(ROOT, f))]
urls = list(dict.fromkeys(urls))
missing = [u for u in urls if u != "./" and not os.path.exists(os.path.join(ROOT, u.split("?")[0]))]
assert not missing, missing

# the version changes whenever a listed file or the page changes, so phones pick up the new copy
h = hashlib.sha1()
for u in urls:
    p = os.path.join(ROOT, "index.html" if u == "./" else u.split("?")[0])
    h.update(u.encode()); h.update(open(p, "rb").read())
VERSION = h.hexdigest()[:10]

sw = f"""/* Amy's offline copy (made by make-sw.py, don't edit by hand).
   After one visit the whole app is on the phone, so it opens even with bad or no Wi-Fi.
   The page itself always tries the network first (3 s), so a new version shows up as soon as it's online. */
const VERSION = "{VERSION}", SHELL = "amy-shell-" + VERSION, MEDIA = "amy-media";
const FILES = {json.dumps(urls, indent=0)};

self.addEventListener("install", e => {{
  e.waitUntil(caches.open(SHELL).then(c => Promise.allSettled(FILES.map(u => c.add(new Request(u, {{ cache: "reload" }}))))).then(() => self.skipWaiting()));
}});
self.addEventListener("activate", e => {{
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("amy-shell-") && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
}});

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);
async function page(req) {{                       // the page: fresh when the network answers within 3 s, else the saved copy
  const c = await caches.open(SHELL);
  try {{ const r = await timeout(fetch(req), 3000); if (r.ok) c.put("./", r.clone()); return r }}
  catch (e) {{ return (await c.match("./")) || Response.error() }}
}}
async function saved(req, name) {{                // app files and photos: the saved copy, else the network (and keep it)
  const hit = await caches.match(req, {{ ignoreVary: true }}); if (hit) return hit;
  const r = await fetch(req); if (r.ok || r.type === "opaque") (await caches.open(name)).put(req, r.clone()); return r;
}}
async function fresh(req) {{                      // fonts: the saved copy right away, refreshed in the background
  const c = await caches.open(MEDIA), hit = await c.match(req);
  const net = fetch(req).then(r => {{ if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r }}).catch(() => hit);
  return hit || net;
}}
self.addEventListener("fetch", e => {{
  const req = e.request; if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (req.mode === "navigate") return e.respondWith(page(req));
  if (u.origin === location.origin) return e.respondWith(saved(req, u.pathname.includes("/data/img/") ? MEDIA : SHELL));
  if (/fonts\\.(googleapis|gstatic)\\.com$/.test(u.hostname)) return e.respondWith(fresh(req));
  if (req.destination === "image") return e.respondWith(saved(req, MEDIA).catch(() => Response.error()));
}});
"""
open(os.path.join(ROOT, "sw.js"), "w", encoding="utf-8").write(sw)
print(f"sw.js written: {len(urls)} files, version {VERSION}")
