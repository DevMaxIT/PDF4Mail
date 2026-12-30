// Hält die App offline bereit. Die Version setzt der Veröffentlichungs-Ablauf auf den Commit.
const VERSION = "dev"
const CACHE = "briefklein-" + VERSION
const FILES = [
  "./", "style.css", "app.js", "worker.js", "engine.js", "manifest.webmanifest", "LIZENZEN.txt", "llms.txt",
  "lib/pdfium.js", "lib/pdfium.wasm", "lib/pdf-lib.js", "lib/mozjpeg.js", "lib/mozjpeg.wasm",
  "fonts/barlow-400.woff2", "fonts/barlow-500.woff2", "fonts/barlow-600.woff2",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
]

self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))))

self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("briefklein-") && k !== CACHE) await caches.delete(k)
  await self.clients.claim()
})()))

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url)
  if (e.request.method === "POST" && url.pathname.endsWith("/teilen")) return e.respondWith(receive(e.request))
  if (e.request.method !== "GET" || url.origin !== location.origin) return
  e.respondWith((async () => {
    const cache = await caches.open(CACHE)
    return await cache.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true }) || fetch(e.request)
  })())
})

// Von anderen Apps geteilte PDFs lokal ablegen, die Seite holt sie dort ab
async function receive(request) {
  const form = await request.formData()
  await caches.delete("geteilt")
  const box = await caches.open("geteilt")
  for (const [i, f] of form.getAll("pdf").entries())
    if (f instanceof File) await box.put("geteilt-" + i, new Response(f, { headers: { "x-name": encodeURIComponent(f.name) } }))
  return Response.redirect("./?geteilt", 303)
}
