import { init, compress, inspect, openView, openFull, pageImage } from "./engine.js"
import { init as pdfium } from "./lib/pdfium.js"
import mozjpeg from "./lib/mozjpeg.js"

const wasm = async f => {
  const r = await fetch(new URL("./lib/" + f, import.meta.url))
  if (!r.ok) throw new Error("Rechenkern konnte nicht geladen werden.")
  return new Uint8Array(await r.arrayBuffer())
}
const ready = Promise.all([wasm("pdfium.wasm"), wasm("mozjpeg.wasm")]).then(([p, j]) => init(pdfium, p, mozjpeg, j))
ready.then(() => postMessage({ type: "ready" }), () => {})
ready.catch(e => postMessage({ type: "error", code: "load", message: e.message }))

const pdf = b => new Blob([b], { type: "application/pdf" }), jpg = b => new Blob([b], { type: "image/jpeg" })
const read = async f => {
  try { return new Uint8Array(await f.arrayBuffer()) }
  catch { throw Object.assign(new Error("Datei nicht lesbar"), { code: "read" }) }
}

// Für die Vorschau bleiben höchstens zwei PDFs offen: das Original und das Ergebnis
const views = new Map()
async function view(M, key, blob, password) {
  let d = views.get(key)
  if (d) return d
  if (views.size > 1) { const [k, old] = views.entries().next().value; old.close(); views.delete(k) }
  const sync = new FileReaderSync()
  d = openView(M, blob.size, (a, n) => new Uint8Array(sync.readAsArrayBuffer(blob.slice(a, a + n))), password) || await openFull(M, await read(blob), password)
  views.set(key, d)
  return d
}

// Aufträge strikt nacheinander: { id, view: Schlüssel, blob, page, password }, { id, inspect: Datei, password } oder { id, files: [{ file, password }], opts }
let chain = Promise.resolve()
onmessage = ({ data }) => { chain = chain.then(() => work(data)) }

async function work(d) {
  const M = await ready
  const on = (phase, part, extra) => postMessage({ type: "progress", id: d.id, phase, part, ...extra })
  try {
    if (d.inspect) {
      const r = await inspect(M, await read(d.inspect), d.password)
      postMessage({ type: "done", id: d.id, result: { pages: r.pages, thumb: r.thumb && jpg(r.thumb) } })
      return
    }
    if (d.view) {
      const img = jpg(pageImage(M, await view(M, d.view, d.blob, d.password), d.page))
      return postMessage({ type: "done", id: d.id, result: img })
    }
    const r = await compress(M, d.files.map(f => ({ name: f.file.name, password: f.password, read: () => read(f.file) })), d.opts, on)
    r.out = r.out && pdf(r.out)
    r.parts = r.parts?.map(p => ({ from: p.from, to: p.to, size: p.data.length, blob: pdf(p.data) }))
    postMessage({ type: "done", id: d.id, result: r })
  } catch (e) {
    const mem = e instanceof RangeError || e instanceof WebAssembly.RuntimeError || /memory|alloc/i.test(e.message)
    postMessage({ type: "error", id: d.id, code: e.code || (mem ? "memory" : "other"), wrong: e.wrong, message: String(e.message || e) })
  }
}
