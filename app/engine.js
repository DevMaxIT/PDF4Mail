// Verkleinert PDFs auf eine Zielgröße und fügt mehrere zu einem zusammen.
// Nur Bilder werden neu berechnet; Text, Vektoren, Links, Lesezeichen und Formulare bleiben erhalten.
//   PDFium   liest, entschlüsselt, zeichnet Seiten und dekodiert Bilder
//   pdf-lib  baut die Objektstruktur um und speichert
//   MozJPEG  schreibt die Bilder
// Läuft im Browser-Worker und in Node (für Tests).
import { PDFDocument, PDFName, PDFNumber, PDFDict, PDFArray, PDFRef, PDFStream, PDFRawStream, PDFString, PDFHexString, PDFBool } from "./lib/pdf-lib.js"

// Von schonend bis zur Lesbarkeitsgrenze. Reicht das nicht, wird geteilt.
export const LEVELS = [
  { dpi: 300, q: 90 }, { dpi: 220, q: 85 }, { dpi: 200, q: 80 }, { dpi: 175, q: 76 }, { dpi: 150, q: 72 },
  { dpi: 135, q: 66 }, { dpi: 120, q: 60 }, { dpi: 110, q: 50 },
]
// Nur auf ausdrücklichen Wunsch (opts.strong): kleine Schrift in Scans kann leiden
const STRONG = [{ dpi: 96, q: 42 }, { dpi: 80, q: 36 }, { dpi: 72, q: 30 }]
const N = s => PDFName.of(s)
const err = (code, message, more) => Object.assign(new Error(message), { code, ...more })

// ---------- PDFium und MozJPEG ----------

export async function init(pdfiumInit, pdfiumWasm, jpegInit, jpegWasm) {
  const P = await pdfiumInit({ wasmBinary: pdfiumWasm })
  P.PDFiumExt_Init()
  return { P, J: await jpegInit({ wasmBinary: jpegWasm, print() {}, printErr() {} }) }
}
const heap = M => M.P.pdfium.HEAPU8
function alloc(M, n) {
  let p = 0
  try { p = M.P.pdfium.wasmExports.malloc(n) } catch { /* unten */ }
  if (!p) throw err("memory", "Speicher reicht nicht")
  return p
}
const free = (M, p) => M.P.pdfium.wasmExports.free(p)

function openPdf(M, bytes, password = "") {
  const mem = alloc(M, bytes.length)
  heap(M).set(bytes, mem)
  const doc = M.P.FPDF_LoadMemDocument(mem, bytes.length, password)
  if (!doc) {
    const code = M.P.FPDF_GetLastError()
    free(M, mem)
    throw code === 4 ? err("password", "Passwort nötig", { wrong: !!password }) : err("invalid", "Die Datei ist kein lesbares PDF.")
  }
  const d = { doc, pages: M.P.FPDF_GetPageCount(doc), close() { M.P.FPDF_CloseDocument(doc); free(M, mem) } }
  if (!d.pages) { d.close(); throw err("invalid", "Das PDF enthält keine Seiten.") }
  return d
}

// Zeichnet eine Seite auf Weiß, Ergebnis RGBA
function draw(M, page, w, h, flags = 0) {
  const buf = alloc(M, w * h * 4), P = M.P
  try {
    const bmp = P.FPDFBitmap_CreateEx(w, h, 4, buf, w * 4)
    P.FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff)
    P.FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, 0x10 | flags) // 0x10: RGBA statt BGRA
    P.FPDFBitmap_Destroy(bmp)
    return heap(M).slice(buf, buf + w * h * 4)
  } finally { free(M, buf) }
}

function withPage(M, d, i, fn) {
  const page = M.P.FPDF_LoadPage(d.doc, i)
  if (!page) return null
  try { return fn(page, M.P.FPDF_GetPageWidthF(page), M.P.FPDF_GetPageHeightF(page)) }
  finally { M.P.FPDF_ClosePage(page) }
}

function jpeg(M, rgba, w, h, quality, gray) {
  const out = M.J.encode(rgba, w, h, {
    quality, baseline: true, arithmetic: false, progressive: false, optimize_coding: true, smoothing: 0,
    color_space: gray ? 1 : 3, quant_table: 3, trellis_multipass: false, trellis_opt_zero: false, trellis_opt_table: false,
    trellis_loops: 1, auto_subsample: true, chroma_subsample: 2, separate_chroma_quality: false, chroma_quality: 75,
  })
  if (!out) throw err("memory", "Speicher reicht nicht")
  return new Uint8Array(out)
}

const ANNOT = 1
function renderPage(M, d, i, maxW = 1500) {
  return withPage(M, d, i, (page, pw, ph) => {
    const s = Math.min(maxW / pw, maxW * 1.47 / ph), w = Math.max(1, Math.round(pw * s)), h = Math.max(1, Math.round(ph * s))
    return jpeg(M, draw(M, page, w, h, ANNOT), w, h, 88)
  })
}

// Kleines Graubild jeder Seite, als 8×8 Felder gemittelt, für den Vergleich mit dem Original
function fingerprint(M, d, i) {
  return withPage(M, d, i, (page, pw, ph) => {
    const s = 240 / Math.max(pw, ph), w = Math.max(8, Math.round(pw * s)), h = Math.max(8, Math.round(ph * s))
    const px = draw(M, page, w, h, ANNOT), sum = new Float64Array(64), n = new Float64Array(64)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = (y * 8 / h | 0) * 8 + (x * 8 / w | 0), o = (y * w + x) * 4
      sum[k] += px[o] * 0.299 + px[o + 1] * 0.587 + px[o + 2] * 0.114; n[k]++
    }
    return sum.map((v, k) => v / n[k])
  }) || new Float64Array(64)
}

// Darstellungsgröße (Zoll) der Bilder einer Seite, nach Pixelmaß
function shownImages(M, d, i) {
  const P = M.P, shown = new Map(), mem = alloc(M, 32), f = () => new Float32Array(heap(M).buffer, mem, 6), u = () => new Uint32Array(heap(M).buffer, mem, 2)
  const mul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]]
  const visit = (o, ctm, depth) => {
    const type = P.FPDFPageObj_GetType(o)
    if (type !== 3 && type !== 5) return
    if (!P.FPDFPageObj_GetMatrix(o, mem)) return
    const m = mul([...f().slice(0, 4)], ctm)
    if (type === 5) { if (depth < 12) for (let k = 0, n = P.FPDFFormObj_CountObjects(o); k < n; k++) visit(P.FPDFFormObj_GetObject(o, k), m, depth + 1); return }
    if (!P.FPDFImageObj_GetImagePixelSize(o, mem, mem + 4)) return
    const [w, h] = u(), key = w + "x" + h, a = Math.hypot(m[0], m[1]) / 72, b = Math.hypot(m[2], m[3]) / 72, old = shown.get(key)
    shown.set(key, old ? [Math.max(old[0], a), Math.max(old[1], b)] : [a, b])
  }
  withPage(M, d, i, page => { for (let k = 0, n = P.FPDFPage_CountObjects(page); k < n; k++) visit(P.FPDFPage_GetObject(page, k), [1, 0, 0, 1], 0) })
  free(M, mem)
  return shown
}

// Schreibt das Dokument neu und ohne Verschlüsselung (Passwort wurde beim Öffnen geprüft)
function plainCopy(M, d) {
  const P = M.P, w = P.PDFiumExt_OpenFileWriter()
  try {
    if (!P.FPDF_SaveAsCopy(d.doc, w, 3)) throw err("invalid", "Die Datei ließ sich nicht entschlüsseln.")
    const n = P.PDFiumExt_GetFileWriterSize(w), mem = alloc(M, n)
    P.PDFiumExt_GetFileWriterData(w, mem, n)
    const out = heap(M).slice(mem, mem + n)
    free(M, mem)
    return out
  } finally { P.PDFiumExt_CloseFileWriter(w) }
}

// ---------- Objektstruktur ----------

const load = bytes => PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, parseSpeed: Infinity, throwOnInvalidObject: false })
const dictOf = o => o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null
const get = (o, ...path) => { for (const k of path) { o = dictOf(o)?.context.lookup(o instanceof PDFStream ? o.dict.get(N(k)) : o.get(N(k))); if (!o) return undefined } return o }
const num = o => o instanceof PDFNumber ? o.asNumber() : 0
const isName = (o, s) => o === N(s)
const items = o => o instanceof PDFArray ? o.asArray() : []
const textOf = o => o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o instanceof PDFName ? o.decodeText() : null

// Ruft fn für alle direkt enthaltenen Werte auf; fn darf einen Ersatz zurückgeben
function eachValue(o, fn) {
  if (o instanceof PDFArray) o.array.forEach((v, i) => { const r = fn(v); if (r) o.array[i] = r })
  else { const d = dictOf(o); if (d) for (const [k, v] of d.dict) { const r = fn(v); if (r) d.dict.set(k, r) } }
}
function deep(o, fn) { // alle Behälter innerhalb eines indirekten Objekts
  const stack = [o]
  while (stack.length) { const x = stack.pop(); fn(x); eachValue(x, v => { if (v instanceof PDFArray || v instanceof PDFDict) stack.push(v) }) }
}
function refsIn(o) { const out = []; deep(o, x => eachValue(x, v => { if (v instanceof PDFRef) out.push(v) })); return out }

// Entfernt alles, was vom Dokument aus nicht mehr erreichbar ist
function sweep(ctx) {
  const map = ctx.indirectObjects, seen = new Set(), stack = [ctx.trailerInfo.Root, ctx.trailerInfo.Info].filter(r => r instanceof PDFRef)
  while (stack.length) { const r = stack.pop(); if (seen.has(r)) continue; seen.add(r); const o = map.get(r); if (o) stack.push(...refsIn(o)) }
  for (const r of [...map.keys()]) if (!seen.has(r)) map.delete(r)
}

async function save(doc) {
  sweep(doc.context)
  for (const o of doc.context.indirectObjects.values()) { // unkomprimierte Datenströme packen
    if (!(o instanceof PDFRawStream) || o.contents.length < 400 || o.dict.has(N("Filter")) || isName(o.dict.get(N("Type")), "Metadata")) continue
    const z = new Uint8Array(await new Response(new Blob([o.contents]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer())
    if (z.length < o.contents.length) { o.contents = z; o.dict.set(N("Filter"), N("FlateDecode")); o.dict.delete(N("DecodeParms")) }
  }
  return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: Infinity })
}

// Flacher Seitenbaum aus den gegebenen Seiten; geerbte Angaben wandern in die Seite selbst
function setPages(doc, leaves) {
  const ctx = doc.context, ref = doc.catalog.get(N("Pages")), tree = doc.catalog.Pages()
  tree.dict.clear()
  tree.set(N("Type"), N("Pages")); tree.set(N("Count"), PDFNumber.of(leaves.length)); tree.set(N("Kids"), ctx.obj(leaves.map(l => l.ref)))
  for (const { node } of leaves) node.set(N("Parent"), ref)
}
function pageLeaves(doc) {
  return doc.getPages().map(({ ref, node }) => {
    const add = ["Resources", "MediaBox", "CropBox", "Rotate"].filter(k => !node.has(N(k))).map(k => {
      let p = node, v
      for (let i = 0; p && i < 60 && !v; i++) { v = p.get(N(k)); p = get(p, "Parent") }
      return [k, v]
    })
    return { ref, node, own: () => add.forEach(([k, v]) => v && node.set(N(k), v)) }
  })
}

// Öffnet auch PDFs mit kaputtem Inhaltsverzeichnis: pdf-lib liest die Objekte der Reihe nach und baut es neu
async function openAny(M, bytes, password) {
  try { return { d: openPdf(M, bytes, password), bytes } }
  catch (e) {
    if (e.code !== "invalid" || !/%PDF-/.test(String.fromCharCode(...bytes.subarray(0, 1024)))) throw e
    let fixed
    try { fixed = await (await load(bytes)).save({ addDefaultPage: false, updateFieldAppearances: false, objectsPerTick: Infinity }) } catch { throw e }
    return { d: openPdf(M, fixed, password), bytes: fixed }
  }
}

function nameTree(root) {
  const out = [], seen = new Set()
  const walk = n => {
    if (!n || seen.has(n)) return
    seen.add(n)
    const l = items(get(n, "Names"))
    for (let i = 0; i + 1 < l.length; i += 2) out.push([textOf(n.context.lookup(l[i])), l[i + 1]])
    for (const k of items(get(n, "Kids"))) walk(n.context.lookup(k))
  }
  walk(root)
  return out
}

// Hängt PDFs aneinander. srcs: [{ doc, name }]
async function join(srcs) {
  const out = await PDFDocument.create({ updateMetadata: false }), ctx = out.context, leaves = [], marks = [], fields = [], files = []
  const form = ctx.obj({}), dr = ctx.obj({}), oc = { all: [], on: [], off: [], order: [] }
  let needAp = false
  for (const [si, { doc, name }] of srcs.entries()) {
    const src = doc.context, cat = doc.catalog, pages = pageLeaves(doc)
    pages.forEach(p => p.own())

    // Benannte Sprungziele auflösen, weil Namen in mehreren Dateien gleich sein können
    const named = new Map(nameTree(get(cat, "Names", "Dests")))
    const old = get(cat, "Dests"); if (old) for (const [k, v] of old.entries()) named.set(k.decodeText(), v)
    const target = v => {
      v = src.lookup(v)
      const t = textOf(v)
      if (t === null) return null
      let d = src.lookup(named.get(t)); if (d instanceof PDFDict) d = get(d, "D")
      return d instanceof PDFArray ? d.clone(src) : null
    }
    if (named.size) for (const o of src.indirectObjects.values()) deep(o, x => {
      const d = dictOf(x); if (!d) return
      for (const k of d.has(N("Dest")) ? ["Dest"] : isName(d.get(N("S")), "GoTo") ? ["D"] : []) { const t = target(d.get(N(k))); if (t) d.set(N(k), t) }
    })

    const outline = get(cat, "Outlines"), acro = get(cat, "AcroForm"), ocp = get(cat, "OCProperties")
    const embedded = nameTree(get(cat, "Names", "EmbeddedFiles"))
    const ocgs = items(get(ocp, "OCGs")), D = get(ocp, "D"), on = items(get(D, "ON")), hidden = isName(get(D, "BaseState"), "OFF") ? ocgs.filter(r => !on.includes(r)) : items(get(D, "OFF"))
    const first = outline?.get(N("First")), last = outline?.get(N("Last")), topFields = items(get(acro, "Fields"))

    // Alle Objekte mit neuen Nummern übernehmen
    const map = new Map(), re = v => v instanceof PDFRef ? map.get(v) || v : v
    for (const r of src.indirectObjects.keys()) map.set(r, ctx.nextRef())
    for (const [r, o] of src.indirectObjects) {
      deep(o, x => { eachValue(x, v => v instanceof PDFRef ? re(v) : undefined); if (x instanceof PDFArray || x instanceof PDFDict) x.context = ctx; if (x instanceof PDFStream) x.dict.context = ctx })
      ctx.assign(map.get(r), o)
    }
    src.indirectObjects.clear()
    for (const p of pages) leaves.push({ ref: re(p.ref), node: p.node })

    const title = PDFHexString.fromText(name.replace(/\.pdf$/i, "")), mark = ctx.obj({ Dest: [re(pages[0].ref), "Fit"] }), mref = ctx.register(mark)
    mark.set(N("Title"), title); marks.push([mref, mark])
    if (first && last) {
      let r = re(first), n = 0
      const seen = new Set()
      while (r && !seen.has(r)) { seen.add(r); const it = ctx.lookup(r); if (!(it instanceof PDFDict)) break; it.set(N("Parent"), mref); n++; r = it.get(N("Next")) }
      if (n) { mark.set(N("First"), re(first)); mark.set(N("Last"), re(last)); mark.set(N("Count"), PDFNumber.of(-n)) }
    }
    if (topFields.length) { // eigener Namensraum je Datei, sonst teilen gleichnamige Felder ihren Wert
      const kids = topFields.map(re), group = ctx.obj({ Kids: kids }), gref = ctx.register(group)
      group.set(N("T"), PDFString.of("Datei" + (si + 1)))
      kids.forEach(k => { const f = ctx.lookup(k); if (f instanceof PDFDict) f.set(N("Parent"), gref) })
      fields.push(gref)
      const da = acro.get(N("DA")); if (da) { group.set(N("DA"), da); if (!form.has(N("DA"))) form.set(N("DA"), da) }
      needAp ||= get(acro, "NeedAppearances")?.asBoolean?.() === true
      const res = get(acro, "DR")
      if (res) for (const [k] of res.entries()) {
        const from = get(res, k.decodeText()); if (!(from instanceof PDFDict)) continue
        if (!dr.has(k)) dr.set(k, ctx.obj({}))
        for (const [n, v] of from.entries()) if (!dr.get(k).has(n)) dr.get(k).set(n, v)
      }
    }
    oc.all.push(...ocgs.map(re)); oc.on.push(...on.map(re)); oc.off.push(...hidden.map(re)); oc.order.push(...items(get(D, "Order")).map(re))
    embedded.forEach(([n, v]) => files.push([`${si + 1}-${n}`, re(v)]))
  }
  setPages(out, leaves)
  const root = ctx.obj({ Type: "Outlines", Count: marks.length }), rref = ctx.register(root)
  marks.forEach(([, m], i) => { m.set(N("Parent"), rref); if (i) m.set(N("Prev"), marks[i - 1][0]); if (marks[i + 1]) m.set(N("Next"), marks[i + 1][0]) })
  root.set(N("First"), marks[0][0]); root.set(N("Last"), marks.at(-1)[0])
  out.catalog.set(N("Outlines"), rref)
  if (fields.length) { form.set(N("Fields"), ctx.obj(fields)); form.set(N("DR"), dr); if (needAp) form.set(N("NeedAppearances"), PDFBool.True); out.catalog.set(N("AcroForm"), form) }
  if (oc.all.length) out.catalog.set(N("OCProperties"), ctx.obj({ OCGs: oc.all, D: { ON: oc.on, OFF: oc.off, Order: oc.order } }))
  if (files.length) out.catalog.set(N("Names"), ctx.obj({ EmbeddedFiles: { Names: files.sort((a, b) => a[0] < b[0] ? -1 : 1).flatMap(([n, v]) => [PDFHexString.fromText(n), v]) } }))
  return out
}

// Neues PDF nur mit den Seiten a (inkl.) bis b (exkl.)
async function part(bytes, a, b) {
  const doc = await load(bytes), ctx = doc.context, all = pageLeaves(doc), keep = all.slice(a, b)
  keep.forEach(p => p.own())
  const gone = new Set([...all.slice(0, a), ...all.slice(b)].map(p => p.ref))
  gone.forEach(r => ctx.delete(r))
  setPages(doc, keep)
  for (const k of ["StructTreeRoot", "PageLabels", "OpenAction"]) doc.catalog.delete(N(k))
  const livePage = it => { let d = get(it, "Dest") || get(it, "A", "D"); if (d instanceof PDFDict) d = get(d, "D"); return d instanceof PDFArray && d.size() ? !gone.has(d.get(0)) : !!get(it, "Dest") || !!get(it, "A") }
  const prune = parent => { // Lesezeichen ohne Ziel in diesem Teil entfernen
    const live = [], seen = new Set()
    for (let r = parent.get(N("First")); r instanceof PDFRef && !seen.has(r);) {
      seen.add(r); const it = ctx.lookup(r); if (!(it instanceof PDFDict)) break
      const next = it.get(N("Next")), kids = it.has(N("First")) ? prune(it) : 0
      if (kids || livePage(it)) live.push([r, it])
      r = next
    }
    live.forEach(([, it], i) => { for (const [k, o] of [["Prev", live[i - 1]], ["Next", live[i + 1]]]) o ? it.set(N(k), o[0]) : it.delete(N(k)) })
    if (live.length) { parent.set(N("First"), live[0][0]); parent.set(N("Last"), live.at(-1)[0]); parent.set(N("Count"), PDFNumber.of(isName(parent.get(N("Type")), "Outlines") ? live.length : -live.length)) }
    else for (const k of ["First", "Last", "Count"]) parent.delete(N(k))
    return live.length
  }
  const outline = get(doc.catalog, "Outlines")
  if (outline && !prune(outline)) doc.catalog.delete(N("Outlines"))
  const alive = r => { // Formularfelder anderer Seiten entfernen
    const f = ctx.lookup(r); if (!(f instanceof PDFDict)) return false
    const kids = get(f, "Kids")
    if (kids instanceof PDFArray) { kids.array = kids.array.filter(alive); return kids.array.length > 0 }
    return !gone.has(f.get(N("P")))
  }
  const fl = get(doc.catalog, "AcroForm", "Fields")
  if (fl instanceof PDFArray) fl.array = fl.array.filter(alive)
  return save(doc)
}

// ---------- Bilder ----------

function findImages(doc) {
  const ctx = doc.context, images = new Map()
  let other = 0
  for (const [ref, o] of ctx.indirectObjects) {
    other += 60
    if (!(o instanceof PDFRawStream)) { if (!(o instanceof PDFDict) && !(o instanceof PDFArray)) continue; other += 30; continue }
    if (!isName(o.dict.get(N("Subtype")), "Image")) { other += o.contents.length; continue }
    const cs = get(o, "ColorSpace"), cs0 = cs instanceof PDFArray ? ctx.lookup(cs.get(0)) : cs, icc = isName(cs0, "ICCBased") ? ctx.lookup(cs.get(1)) : null
    const im = { ref, o, raw: o.contents.length, w: num(get(o, "Width")), h: num(get(o, "Height")), inW: 0, inH: 0 }
    im.gray = isName(cs0, "DeviceGray") || isName(cs0, "CalGray") || num(get(icc, "N")) === 1
    im.use = im.raw > 1500 && im.w > 1 && im.h > 1 && get(o, "ImageMask")?.asBoolean?.() !== true && num(get(o, "BitsPerComponent")) !== 1
      && !(get(o, "Mask") instanceof PDFArray) && !num(get(o, "SMaskInData"))
    images.set(o, im)
  }
  for (const im of images.values()) {
    const m = images.get(get(im.o, "SMask")); if (!m) continue
    m.mask = true; m.gray = true; m.parent = im
    if (get(m.o, "Matte")) m.use = im.use = false // vormultipliziert: Maße müssen gleich bleiben
  }
  return { images, other }
}

// Trägt je Bild die größte Darstellung ein, liefert die Bilddaten je Seite
function measure(M, d, doc, images, tick) {
  return doc.getPages().map(({ node }, p) => {
    const shown = shownImages(M, d, p), seen = new Set(), stack = []
    let weight = 0, up = node, res
    for (let i = 0; up && i < 60 && !res; i++) { res = up.get(N("Resources")); up = get(up, "Parent") }
    for (const v of [res, node.get(N("Annots"))]) if (v) stack.push(v)
    while (stack.length) {
      let o = stack.pop()
      if (o instanceof PDFRef) { if (seen.has(o)) continue; seen.add(o); o = doc.context.lookup(o) }
      if (!o) continue
      const t = dictOf(o)?.get(N("Type"))
      if (isName(t, "Page") || isName(t, "Pages") || isName(t, "StructElem") || isName(t, "Catalog")) continue
      const im = images.get(o), s = im && shown.get(im.w + "x" + im.h)
      if (s) { im.inW = Math.max(im.inW, s[0]); im.inH = Math.max(im.inH, s[1]); weight += im.raw }
      stack.push(...refsIn(o))
    }
    tick(p + 1)
    return weight
  })
}

function target(im, lv) {
  // Nicht gemessene Bilder: so tun, als füllten sie eine A4-Seite.
  const own = im.mask ? im.parent : im, inW = own.inW || (im.w > im.h ? 11.7 : 8.3), inH = own.inH || (im.w > im.h ? 8.3 : 11.7)
  const f = Math.min(1, Math.max(lv.dpi * inW / im.w, lv.dpi * inH / im.h))
  return [Math.max(1, Math.round(im.w * f)), Math.max(1, Math.round(im.h * f))]
}

// Einseitiges PDF, das nur dieses Bild zeigt. So dekodiert PDFium jedes Bildformat und jeden Farbraum.
function imagePdf(ctx, im) {
  const parts = [], offs = new Map()
  let pos = 0
  const latin = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255)
  const put = x => { const b = typeof x === "string" ? latin(x) : x; parts.push(b); pos += b.length }
  put("%PDF-1.7\n")
  const need = [im.ref], seen = new Set(need), skip = new Set(["SMask", "Mask", "Metadata", "Alternates", "OPI", "PieceInfo", "OC", "Length", "StructParent"])
  while (need.length) {
    const r = need.pop(), o = ctx.lookup(r)
    if (!o) continue
    let dict = o
    if (o instanceof PDFStream) { dict = PDFDict.withContext(ctx); for (const [k, v] of o.dict.entries()) if (!(r === im.ref ? skip.has(k.decodeText()) : k === N("Length"))) dict.set(k, v) }
    for (const x of refsIn(dict)) if (!seen.has(x)) { seen.add(x); need.push(x) }
    offs.set(r.objectNumber, pos)
    put(`${r.objectNumber} 0 obj\n`)
    if (o instanceof PDFStream) { put(dict.toString().replace(/>>\s*$/, `/Length ${o.contents.length} >>\nstream\n`)); put(o.contents); put("\nendstream") } else put(o.toString())
    put("\nendobj\n")
  }
  const b = ctx.largestObjectNumber + 1, add = (n, s) => { offs.set(n, pos); put(`${n} 0 obj\n${s}\nendobj\n`) }, c = "1000 0 0 1000 0 0 cm /I Do"
  add(b, `<</Type/Catalog/Pages ${b + 1} 0 R>>`)
  add(b + 1, `<</Type/Pages/Count 1/Kids[${b + 2} 0 R]>>`)
  add(b + 2, `<</Type/Page/Parent ${b + 1} 0 R/MediaBox[0 0 1000 1000]/Contents ${b + 3} 0 R/Resources<</XObject<</I ${im.ref.objectNumber} 0 R>>>>>>`)
  add(b + 3, `<</Length ${c.length}>>\nstream\n${c}\nendstream`)
  const at = pos
  put("xref\n0 1\n0000000000 65535 f \n")
  for (const [n, p] of [...offs].sort((x, y) => x[0] - y[0])) put(`${n} 1\n${String(p).padStart(10, "0")} 00000 n \n`)
  put(`trailer\n<</Size ${b + 4}/Root ${b} 0 R>>\nstartxref\n${at}\n%%EOF`)
  const out = new Uint8Array(pos)
  let i = 0
  for (const p of parts) { out.set(p, i); i += p.length }
  return out
}

// Kodiert ein Bild in einer oder mehreren Stufen
function encode(M, ctx, im, levels, gray) {
  let d
  try {
    d = openPdf(M, imagePdf(ctx, im))
    return withPage(M, d, 0, page => {
      if (!M.P.FPDFPage_CountObjects(page)) throw new Error("nicht dekodierbar")
      return levels.map(lv => {
        const [w, h] = target(im, lv), g = gray || im.gray
        return { w, h, gray: g, data: jpeg(M, draw(M, page, w, h), w, h, im.mask ? Math.max(lv.q, 75) : lv.q, g) }
      })
    })
  } catch (e) { if (e.code === "memory") throw e; im.use = false; return null } // nicht dekodierbar: Original behalten
  finally { d?.close() }
}

function choose(sizes, budget) {
  const i = sizes.findIndex(s => s <= budget)
  return i < 0 ? sizes.length - 1 : i
}

// ---------- Öffentliche Funktionen ----------

/** Kurzinfo für die Dateiliste */
export async function inspect(M, bytes, password) {
  const { d } = await openAny(M, bytes, password), out = { pages: d.pages }
  try { out.thumb = renderPage(M, d, 0, 160) } catch { /* ohne Vorschaubild weiter */ }
  d.close()
  return out
}

/** Öffnet ein PDF zum Anzeigen. readAt(pos, länge) liefert Bytes, so muss nie die ganze Datei in den Speicher. */
export function openView(M, size, readAt, password = "") {
  const lib = M.P.pdfium, mem = alloc(M, 12)
  const block = lib.addFunction((_, pos, buf, n) => {
    try { heap(M).set(readAt(pos >>> 0, n >>> 0), buf >>> 0); return 1 } catch { return 0 }
  }, "iiiii")
  new Uint32Array(heap(M).buffer, mem, 3).set([size, block, 0])
  const doc = M.P.FPDF_LoadCustomDocument(mem, password), done = () => { lib.removeFunction(block); free(M, mem) }
  if (!doc) { done(); return null }
  return { doc, pages: M.P.FPDF_GetPageCount(doc), close() { M.P.FPDF_CloseDocument(doc); done() } }
}
/** Zeichnet eine Seite (ab 0) als JPEG */
export const pageImage = (M, d, i) => renderPage(M, d, i)
/** Ersatz für openView bei beschädigten Dateien, liest alles */
export const openFull = async (M, bytes, password) => (await openAny(M, bytes, password)).d

/**
 * files: [{ name, password, read() → Promise<Uint8Array> }], mehrere werden zu einem PDF
 * opts: { limit: Bytes, gray, strong } · on(phase, anteil)
 */
export async function compress(M, files, opts, on = () => {}) {
  const LV = opts.strong ? [...LEVELS, ...STRONG] : LEVELS, joined = files.length > 1
  const srcs = [], prints = [], images = new Map()
  let before = 0, signed = false, unlocked = false, original

  for (const [i, f] of files.entries()) {
    const tick = x => on("read", (i + x) / files.length)
    tick(0)
    let bytes = await f.read()
    before += bytes.length
    let d
    try { ({ d, bytes } = await openAny(M, bytes, f.password)) } catch (e) { e.index = i; throw e }
    try {
      original = bytes
      let doc
      if (M.P.FPDF_GetSecurityHandlerRevision(d.doc) !== -1) { unlocked = true; bytes = plainCopy(M, d) }
      try { doc = await load(bytes); if (doc.getPageCount() !== d.pages) doc = null } catch { doc = null }
      if (!doc) { // beschädigter Aufbau: PDFium repariert die Datei
        doc = await load(plainCopy(M, d))
        if (doc.getPageCount() !== d.pages) throw err("invalid", "Der Aufbau dieses PDFs ist beschädigt.")
      }
      bytes = null
      tick(0.2)
      sweep(doc.context)
      const sig = num(get(doc.catalog, "AcroForm", "SigFlags")) & 1
      if (sig) {
        signed = true
        doc.catalog.delete(N("Perms")); get(doc.catalog, "AcroForm").delete(N("SigFlags"))
        for (const o of doc.context.indirectObjects.values()) if (o instanceof PDFDict && isName(o.get(N("FT")), "Sig")) o.delete(N("V"))
      }
      const found = findImages(doc)
      measure(M, d, doc, found.images, n => tick(0.2 + 0.2 * n / d.pages))
      for (const [k, v] of found.images) images.set(k, v)
      for (let p = 0; p < d.pages; p++) { prints.push(fingerprint(M, d, p)); tick(0.4 + 0.5 * (p + 1) / d.pages) }
      srcs.push({ doc, name: f.name })
    } finally { d.close() }
    tick(1)
  }
  const doc = joined ? await join(srcs) : srcs[0].doc, pages = prints.length
  srcs.length = 0
  if (joined) { original = null; for (const [ref, o] of doc.context.indirectObjects) { const im = images.get(o); if (im) im.ref = ref } }

  sweep(doc.context)
  const ctx = doc.context, info = findImages(doc)
  const kept0 = [...info.images.keys()].map(o => images.get(o)).filter(Boolean), list = kept0.filter(i => i.use)
  const fixed = info.other + kept0.filter(i => !i.use).reduce((a, i) => a + i.raw, 0)
  const rawSum = fixed + list.reduce((a, i) => a + i.raw, 0), budget = opts.limit * 0.98
  let level = -1, done = new Map()

  if (list.length && (rawSum > budget || opts.gray)) {
    // Stichprobe: Bytes je Bildpunkt und Stufe, daraus die passende Stufe schätzen
    const big = [...list].sort((a, b) => b.raw - a.raw), sample = [], step = Math.max(1, Math.floor(Math.min(big.length, 60) / 3))
    for (let i = 0; i < big.length && sample.length < 3; i += step) sample.push(big[i])
    const probe = [0, 3, 5, 7, 10].filter(l => l < LV.length), cache = new Map(), bytes = LV.map(() => 0), px = LV.map(() => 0)
    sample.forEach((im, i) => {
      const e = encode(M, ctx, im, probe.map(l => LV[l]), opts.gray)
      if (e) { cache.set(im, new Map(e.map((x, k) => [probe[k], x]))); e.forEach((x, k) => { bytes[probe[k]] += x.data.length; px[probe[k]] += x.w * x.h }) }
      on("sample", (i + 1) / sample.length)
    })
    // Stufen zwischen den Proben interpolieren
    const known = probe.filter(l => px[l]), bpp = LV.map((_, l) => {
      if (!known.length) return 0.3
      const a = known.findLast(k => k <= l) ?? known[0], b = known.find(k => k >= l) ?? known.at(-1), va = bytes[a] / px[a], vb = bytes[b] / px[b]
      return a === b ? va : va + (vb - va) * (l - a) / (b - a)
    })
    const est = LV.map((lv, l) => fixed + list.reduce((a, im) => {
      const [w, h] = target(im, lv); return a + Math.min(im.raw, w * h * bpp[l] + 600)
    }, 0))
    const tried = new Set()
    let best = null, l = choose(est, budget)
    while (!tried.has(l) && tried.size < 4) {
      tried.add(l)
      const out = new Map()
      let sum = fixed
      list.forEach((im, i) => {
        const e = im.use && (cache.get(im)?.get(l) || encode(M, ctx, im, [LV[l]], opts.gray)?.[0])
        const needGray = opts.gray && !im.gray
        if (e && (e.data.length < im.raw * 0.92 || (needGray && e.data.length < im.raw * 1.1))) { out.set(im, e); sum += e.data.length }
        else sum += im.raw
        if (i % 4 === 0 || i === list.length - 1) on("images", (i + 1) / list.length, { pass: tried.size })
      })
      if (!best || (sum <= budget && (best.sum > budget || l < best.l)) || (best.sum > budget && sum < best.sum)) best = { l, sum, out }
      const corr = (sum - fixed) / Math.max(1, est[l] - fixed), next = choose(est.map(s => fixed + (s - fixed) * corr), budget)
      // hoch oder runter korrigieren, bis die Stufe gerade so passt
      l = sum > budget ? Math.min(LV.length - 1, Math.max(l + 1, next)) : Math.min(l, next)
    }
    level = best.l; done = best.out
  }

  on("save", 0)
  for (const [im, e] of done) {
    const d = im.o.dict
    im.o.contents = e.data
    for (const k of ["DecodeParms", "Decode", "Metadata", "PieceInfo", "OPI", "Alternates", "Intent"]) d.delete(N(k))
    d.set(N("Filter"), N("DCTDecode")); d.set(N("ColorSpace"), N(e.gray ? "DeviceGray" : "DeviceRGB"))
    d.set(N("Width"), PDFNumber.of(e.w)); d.set(N("Height"), PDFNumber.of(e.h)); d.set(N("BitsPerComponent"), PDFNumber.of(8))
  }
  for (const { node } of doc.getPages()) { node.delete(N("Thumb")); node.delete(N("PieceInfo")) }
  let out = await save(doc)
  const kept = !joined && out.length >= before // schon optimal: Original weitergeben
  if (kept) out = null
  const after = kept ? before : out.length

  on("check", 0)
  const src = out || original, res = openPdf(M, src, out ? "" : files[0].password), differs = []
  if (res.pages !== pages) throw err("check", "Seitenzahl stimmt nicht")
  if (!kept) for (let p = 0; p < pages; p++) {
    const f = fingerprint(M, res, p)
    if (f.some((v, k) => Math.abs(v - prints[p][k]) > 12)) differs.push(p + 1)
    on("check", (p + 1) / pages)
  }
  res.close()

  let parts = null
  if (after > opts.limit && pages > 1) {
    let whole = src
    if (kept && unlocked) { const d = openPdf(M, src, files[0].password); whole = plainCopy(M, d); d.close() }
    parts = await split(whole, pages, opts.limit, f => on("split", f))
  }
  return { before, after, pages, level: done.size ? LV[level] : null, images: done.size, strong: level >= LEVELS.length,
    out, kept, signed, unlocked, parts, differs }
}

async function split(bytes, pages, limit, on) {
  const k = Math.min(pages, Math.ceil(bytes.length / limit)), todo = [], out = []
  for (let i = 0; i < k; i++) todo.push([Math.round(i * pages / k), Math.round((i + 1) * pages / k)])
  while (todo.length) {
    const [a, b] = todo.shift(), data = await part(bytes, a, b)
    if (data.length > limit && b - a > 1) { const m = (a + b) >> 1; todo.unshift([a, m], [m, b]) }
    else out.push({ from: a + 1, to: b, data })
    on(b / pages)
  }
  return out
}
