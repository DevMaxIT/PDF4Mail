// Kleiner Server zum Ausprobieren: npm start
import http from "node:http"
import { readFile } from "node:fs/promises"
import { extname, join, normalize } from "node:path"
const root = join(import.meta.dirname, "../app"), port = process.env.PORT || 8080
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".txt": "text/plain" }
http.createServer(async (q, s) => {
  try {
    let p = normalize(decodeURIComponent(new URL(q.url, "http://x").pathname))
    if (p.endsWith("/")) p += "index.html"
    const data = await readFile(join(root, p))
    s.writeHead(200, { "content-type": (types[extname(p)] || "application/octet-stream") + (/\.(html|js|css|txt)$/.test(p) ? "; charset=utf-8" : "") }).end(data)
  } catch { s.writeHead(404).end("Nicht gefunden") }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`))
