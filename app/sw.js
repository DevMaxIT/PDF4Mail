// Hält die App offline bereit. Die Version setzt der Veröffentlichungs-Ablauf auf den Commit.
const VERSION = "dev"
const CACHE = "pdf4mail-" + VERSION
const FILES = [
  "./", "de/", "style.css", "lang.js", "strings.js", "device.js", "app.js", "worker.js", "engine.js", "manifest.webmanifest", "manifest.de.webmanifest", "LICENSES.txt", "llms.txt",
  "lib/pdfium.js", "lib/pdfium.wasm", "lib/pdf-lib.js", "lib/mozjpeg.js", "lib/mozjpeg.wasm",
  "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
]

self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))))

// Die Seite bittet darum, solange sie unbenutzt ist. Andere offene Tabs könnten gerade rechnen, dann wird gewartet.
self.addEventListener("message", e => {
  if (e.data === "update") e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(c => c.length < 2 && self.skipWaiting()))
})

self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("pdf4mail-") && k !== CACHE && k !== "pdf4mail-shared") await caches.delete(k)
  await self.clients.claim()
})()))

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url)
  if (e.request.method === "POST" && url.pathname.endsWith("/share")) return e.respondWith(receive(e.request))
  if (e.request.method !== "GET" || url.origin !== location.origin) return
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(e.request, { ignoreSearch: true })
    if (hit || e.request.mode !== "navigate") return hit || fetch(e.request)
    return fetch(e.request).catch(() => cache.match(url.pathname.includes("/de/") ? "de/" : "./"))
  })())
})

// Von anderen Apps geteilte PDFs lokal ablegen, die Seite holt sie dort ab
async function receive(request) {
  const form = await request.formData()
  await caches.delete("pdf4mail-shared")
  const box = await caches.open("pdf4mail-shared")
  for (const [i, f] of form.getAll("pdf").entries())
    if (f instanceof File) await box.put("file-" + i, new Response(f, { headers: { "x-name": encodeURIComponent(f.name) } }))
  return Response.redirect("./?shared", 303)
}
