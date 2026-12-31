import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { deflateSync } from "node:zlib"
import { init, openView, pageImage, compress, inspect } from "../app/engine.js"
import { init as pdfium } from "../app/lib/pdfium.js"
import mozjpeg from "../app/lib/mozjpeg.js"
import { PDFDocument, PDFName, PDFRawStream, PDFDict } from "../app/lib/pdf-lib.js"

const app = join(import.meta.dirname, "../app"), wasm = f => readFileSync(join(app, "lib", f))
const M = await init(pdfium, wasm("pdfium.wasm"), mozjpeg, wasm("mozjpeg.wasm"))

// Verrauschtes Bild, wie ein Scan schwer zu packen
function noise(w, h, n = 3) {
  const px = new Uint8Array(w * h * n)
  let s = 7
  for (let i = 0; i < px.length; i++) { s = s * 1103515245 + 12345 & 0x7fffffff; px[i] = 120 + 90 * Math.sin(i / n / w / 90) + (s >> 16) % 30 }
  return px
}
function image(doc, w, h, extra = {}) {
  const ctx = doc.context, data = deflateSync(noise(w, h), { level: 1 })
  return ctx.register(PDFRawStream.of(ctx.obj({ Type: "XObject", Subtype: "Image", Width: w, Height: h, BitsPerComponent: 8, ColorSpace: "DeviceRGB", Filter: "FlateDecode", ...extra }), new Uint8Array(data)))
}
async function scan(pages, { mask, field } = {}) {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([595, 842]), ctx = doc.context
    let extra = {}
    if (mask) extra = { SMask: ctx.register(PDFRawStream.of(ctx.obj({ Type: "XObject", Subtype: "Image", Width: 600, Height: 600, BitsPerComponent: 8, ColorSpace: "DeviceGray", Filter: "FlateDecode" }), new Uint8Array(deflateSync(noise(600, 600, 1))))) }
    page.node.setXObject(PDFName.of("I"), image(doc, 1200, 1700, extra))
    page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream("q 595 0 0 842 0 0 cm /I Do Q")))
  }
  if (field) { const f = doc.getForm().createTextField("name"); f.setText(field); f.addToPage(doc.getPage(0), { x: 50, y: 50 }) }
  return doc.save()
}
const file = (name, bytes) => ({ name, read: async () => new Uint8Array(bytes) })
const open = b => PDFDocument.load(b)

test("verkleinert unter die Grenze, alle Seiten sehen gleich aus", async () => {
  const src = await scan(3), r = await compress(M, [file("a.pdf", src)], { limit: 1.5e6 })
  assert.ok(src.length > 5e6)
  assert.ok(r.after <= 1.5e6, `zu groß: ${r.after}`)
  assert.equal(r.out.length, r.after)
  assert.deepEqual(r.differs, [])
  assert.equal((await open(r.out)).getPageCount(), 3)
})

test("Bilder mit Transparenz bleiben sichtbar", async () => {
  const r = await compress(M, [file("a.pdf", await scan(1, { mask: true }))], { limit: 4e5 })
  assert.deepEqual(r.differs, [])
  const img = [...(await open(r.out)).context.indirectObjects.values()].find(o => o instanceof PDFRawStream && o.dict.has(PDFName.of("SMask")))
  assert.ok(img, "Transparenzmaske fehlt")
})

test("fügt zusammen, mit Lesezeichen und getrennten Formularfeldern", async () => {
  const r = await compress(M, [file("eins.pdf", await scan(1, { field: "Anna" })), file("zwei.pdf", await scan(2, { field: "Ben" }))], { limit: 2e6 })
  const doc = await open(r.out)
  assert.equal(doc.getPageCount(), 3)
  assert.deepEqual(r.differs, [])
  assert.deepEqual(doc.getForm().getFields().map(f => [f.getName(), f.getText()]), [["Datei1.name", "Anna"], ["Datei2.name", "Ben"]])
  const first = doc.catalog.lookup(PDFName.of("Outlines"), PDFDict).lookup(PDFName.of("First"), PDFDict)
  assert.equal(first.lookup(PDFName.of("Title")).decodeText(), "eins")
})

test("behält die Reihenfolge der Liste, auch gegen das Alphabet", async () => {
  const make = async sizes => { const d = await PDFDocument.create(); sizes.forEach(w => d.addPage([w, 500])); return d.save() }
  const r = await compress(M, [file("z.pdf", await make([310, 320])), file("a.pdf", await make([330])), file("m.pdf", await make([340, 350]))], { limit: 1e6 })
  assert.deepEqual((await open(r.out)).getPages().map(p => p.getWidth()), [310, 320, 330, 340, 350])
})

test("zeigt jede Seite einzeln an, ohne alles zu laden", async () => {
  const src = await scan(3)
  let read = 0
  const v = openView(M, src.length, (a, n) => { read += n; return src.subarray(a, a + n) })
  assert.equal(v.pages, 3)
  assert.deepEqual([...pageImage(M, v, 2).slice(0, 2)], [0xff, 0xd8])
  assert.ok(read < src.length * 0.7, `gelesen: ${read} von ${src.length}`)
  v.close()
  assert.equal(openView(M, 5, () => new Uint8Array(5)), null)
})

test("teilt auf, wenn es sonst unleserlich würde", async () => {
  const r = await compress(M, [file("a.pdf", await scan(4))], { limit: 4e4 })
  assert.ok(r.after > 4e4)
  assert.ok(r.parts.length > 1)
  assert.equal(r.parts[0].from, 1)
  assert.equal(r.parts.at(-1).to, 4)
  let n = 0
  for (const p of r.parts) n += (await open(p.data)).getPageCount()
  assert.equal(n, 4)
})

test("repariert PDFs ohne Inhaltsverzeichnis", async () => {
  const doc = await open(await scan(1)), full = await doc.save({ useObjectStreams: false }), at = Buffer.from(full).lastIndexOf("\nxref")
  assert.equal((await inspect(M, full.slice(0, at))).pages, 1)
})

test("lehnt Dateien ab, die kein PDF sind", async () => {
  await assert.rejects(inspect(M, new TextEncoder().encode("hallo")), { code: "invalid" })
})

test("Service Worker hält alle Dateien der App bereit", () => {
  const listed = [...readFileSync(join(app, "sw.js"), "utf8").match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1])
  const real = readdirSync(app, { recursive: true }).map(f => f.replaceAll("\\", "/")).filter(f => statSync(join(app, f)).isFile() && !["sw.js", "index.html", "de/index.html"].includes(f))
  assert.deepEqual(listed.filter(f => !f.endsWith("/")).sort(), real.sort())
})
