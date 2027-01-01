import { strings } from "./strings.js"
import { device } from "./device.js"
if (document.documentElement.dataset.go) await new Promise(() => {}) // Weiterleitung läuft
const lang = document.documentElement.lang, T = strings[lang]
const $ = i => document.getElementById(i)
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n }
const mbn = b => (Math.max(b, 1e5) / 1e6).toLocaleString(T.locale, { maximumFractionDigits: b < 1e8 ? 1 : 0 })
const mb = b => mbn(b) + " MB", pg = T.pages, base = n => n.replace(/\.pdf$/i, "")
const icon = d => { const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return t.content.firstChild }

let files = [], results = [], urls = []
function show(id) {
  for (const s of ["start", "list", "run", "done"]) $(s).hidden = s !== id
  $("about").hidden = id !== "start"
  scrollTo(0, 0); $(id).querySelector("h1").focus({ preventScroll: true })
}

// ---- Rechenkern ----
let worker, seq = 0, dead = false, loadedNow
const loaded = new Promise(ok => { loadedNow = ok })
const open = new Map()
function boot() {
  worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" })
  worker.onmessage = ({ data: d }) => {
    if (d.type === "error" && d.id == null) return fail({ code: "load" }, true)
    if (d.type === "ready") return loadedNow()
    const job = open.get(d.id)
    if (!job) return
    if (d.type === "progress") return job.on?.(d)
    open.delete(d.id)
    d.type === "done" ? job.ok(d.result) : job.no(d)
  }
  worker.onerror = e => { e.preventDefault?.(); fail({ code: open.size ? "memory" : "load" }, !open.size) }
}
function fail(err, forGood) {
  dead ||= forGood
  if (forGood) { $("info").textContent = T.err.load; $("info").style.fontWeight = 600 }
  const jobs = [...open.values()]; open.clear(); worker.terminate(); if (!dead) boot()
  jobs.forEach(j => j.no(err))
}
// Neuer Worker gibt den Arbeitsspeicher vollständig frei
function renew() { open.clear(); worker.terminate(); if (!dead) boot() }
const ask = (msg, on) => new Promise((ok, no) => { if (dead) return no({ code: "load" }); const id = ++seq; open.set(id, { ok, no, on }); worker.postMessage({ ...msg, id }) })

// ---- Einstellungen ----
const KEY = "pdf-mail-v2"
try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { $("lim").value = s.lim; if ($("lim").selectedIndex < 0) $("lim").value = "20"; $("own").value = +s.own || 15; $("gray").checked = !!s.gray } } catch {}
const mail = () => $("lim").value === "x" ? Math.min(500, Math.max(1, +$("own").value || 15)) : +$("lim").value
// Anhänge wachsen beim Versand um rund 37 % (Base64 mit Zeilenumbrüchen)
const limit = () => Math.floor(mail() * 1e6 / 1.37)
const joining = () => ready().length > 1 && $("mJoin").checked
const ready = () => files.filter(f => f.pages)
function settings() {
  $("ownRow").hidden = $("lim").value !== "x"
  $("calc").textContent = T.calc(joining() || ready().length < 2, mb(limit()), mail())
  try { localStorage.setItem(KEY, JSON.stringify({ lim: $("lim").value, own: $("own").value, gray: $("gray").checked })) } catch {}
}

// ---- Dateiliste ----
function add(list) {
  for (const file of list) {
    const f = { file, li: el("li") }
    files.push(f); $("files").append(f.li); look(f)
  }
  if (files.length) { draw(); if ($("list").hidden) show("list") }
}
async function look(f, password) {
  f.busy = true; f.err = null; row(f); draw()
  try { const r = await ask({ inspect: f.file, password }); f.pages = r.pages; f.password = password; if (r.thumb) f.thumb = URL.createObjectURL(r.thumb) }
  catch (e) { f.err = e }
  f.busy = false
  if (files.includes(f)) { row(f); draw() }
}
function row(f) {
  const pw = f.err?.code === "password"
  const th = el("div", { className: "th" }, f.thumb ? el("img", { src: f.thumb, alt: "" }) : null)
  const sub = f.busy ? T.reading : pw ? (f.err.wrong ? T.pwWrong : T.pwNeeded) : f.err ? T.err[f.err.code] || T.errRead : `${pg(f.pages)}, ${mb(f.file.size)}`
  const rm = el("button", { type: "button", className: "ic", ariaLabel: T.remove(f.file.name), onclick: () => { files.splice(files.indexOf(f), 1); f.li.remove(); if (f.thumb) URL.revokeObjectURL(f.thumb); files.length ? draw() : show("start") } }, icon("M6 6l12 12M18 6L6 18"))
  const grip = el("button", { type: "button", className: "ic grip", ariaLabel: T.move(f.file.name) }, icon("M5 9h14M5 15h14"))
  grip.onkeydown = e => { const d = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); move(f, files.indexOf(f) + d); grip.focus() } }
  grip.onpointerdown = e => {
    if (e.button) return
    e.preventDefault(); grip.setPointerCapture(e.pointerId); f.li.classList.add("drag")
    grip.onpointermove = m => {
      const i = files.indexOf(f), a = files[i - 1]?.li.getBoundingClientRect(), b = files[i + 1]?.li.getBoundingClientRect()
      if (a && m.clientY < a.top + a.height / 2) move(f, i - 1)
      else if (b && m.clientY > b.top + b.height / 2) move(f, i + 1)
      if (m.clientY < 70) scrollBy(0, -8); else if (m.clientY > innerHeight - 130) scrollBy(0, 8)
    }
    grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; f.li.classList.remove("drag") }
  }
  f.grip = grip
  f.li.replaceChildren(th, el("div", {}, el("div", { className: "nm", textContent: f.file.name }), el("div", { className: "small " + (f.err ? "bad" : "soft"), textContent: sub })), rm, grip)
  if (pw) {
    const inp = el("input", { type: "password", autocomplete: "off", required: true, placeholder: T.password, ariaLabel: T.pwFor(f.file.name) })
    const form = el("form", {}, inp, el("button", { textContent: T.unlock }))
    form.onsubmit = e => { e.preventDefault(); look(f, inp.value) }
    f.li.append(form)
  }
}
// Verschiebt den Nachbarn statt der gezogenen Zeile, damit der Griff den Zeiger behält
function move(f, to) {
  const i = files.indexOf(f)
  if (to < 0 || to >= files.length || to === i) return
  const other = files[to]
  files[i] = other; files[to] = f
  to > i ? f.li.before(other.li) : f.li.after(other.li)
  draw()
}
function draw() {
  const ok = ready(), many = ok.length > 1, busy = files.some(f => f.busy), pw = files.some(f => f.err?.code === "password")
  $("lh").textContent = files.length === 1 ? T.yourPdf : T.nPdfs(files.length)
  files.forEach(f => { f.grip.hidden = files.length < 2; f.li.classList.toggle("solo", files.length < 2) })
  files.forEach(f => { const i = joining() ? ok.indexOf(f) : -1; f.li.firstChild.dataset.n = i < 0 ? "" : i + 1 })
  $("sortHint").hidden = !joining(); $("mode").hidden = !many
  $("more").textContent = files.length > 1 ? T.more : T.moreOne
  $("go").disabled = busy || pw || !ok.length || dead
  $("go").textContent = busy ? T.goBusy : pw ? T.goPw : joining() ? T.goJoin(ok.length) : many ? T.goMany(ok.length) : T.go
  settings()
}
$("list").addEventListener("input", e => { if (e.target.type !== "password") draw() })
const pick = () => $("file").click()
$("pick").onclick = $("art").onclick = $("more").onclick = pick
$("file").onchange = e => { add([...e.target.files]); e.target.value = "" }
let depth = 0
const over = on => $("start").classList.toggle("over", on)
addEventListener("dragenter", e => { e.preventDefault(); depth++; over(true) })
addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; over(false) } })
addEventListener("dragover", e => e.preventDefault())
addEventListener("drop", e => { e.preventDefault(); depth = 0; over(false); if ($("run").hidden && $("done").hidden) add([...e.dataTransfer.files]) })

// ---- Bearbeiten ----
const PH = { read: [0, 25], sample: [25, 50], images: [50, 88], save: [88, 90], check: [90, 96], split: [96, 100] }
let turn = 0
async function run(strong, only) {
  const me = ++turn, list = ready(), join = joining()
  const jobs = only ? [only] : join ? [{ files: list, join }] : list.map(f => ({ files: [f], join: false }))
  const opts = { limit: limit(), gray: $("gray").checked, strong: !!strong }, m = mail()
  show("run")
  for (const [i, job] of jobs.entries()) {
    let top = 0
    const paint = v => { top = Math.max(top, v); const all = (i + top / 100) / jobs.length * 100; $("pct").textContent = (Math.floor(all) / 100).toLocaleString(T.locale, { style: "percent" }); $("bar").style.width = all + "%" }
    paint(0); $("stat").textContent = T.begin
    Object.assign(job, { res: null, err: null, opts, mail: m, name: job.name || (job.join ? T.joined : base(job.files[0].file.name) + T.small) })
    try {
      job.res = await ask({ files: job.files.map(f => ({ file: f.file, password: f.password })), opts }, d => {
        const [a, b] = PH[d.phase]; paint(a + (b - a) * d.part)
        $("stat").textContent = (jobs.length > 1 ? T.fileOf(i + 1, jobs.length) : "") + T.phase[d.phase]
      })
    } catch (e) { job.err = e }
    if (me !== turn) return
    renew()
  }
  if (!only) results = jobs
  finish()
}
$("go").onclick = () => run()
$("stop").onclick = () => { turn++; renew(); results.length ? finish() : show("list") }
$("back").onclick = () => { results = []; show("list") }
$("fresh").onclick = () => { results = []; files.forEach(f => f.thumb && URL.revokeObjectURL(f.thumb)); files = []; $("files").replaceChildren(); $("mJoin").checked = true; show("start") }

// ---- Speichern ----
const say = t => { $("msg").textContent = t; $("msg").hidden = !t }
const pdfName = name => (name.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\.pdf$/i, "") || T.untitled) + ".pdf"
function store(name, data) {
  const u = URL.createObjectURL(data)
  el("a", { href: u, download: pdfName(name) }).click()
  setTimeout(() => URL.revokeObjectURL(u), 60000)
  say(T.saved)
}
// Teilen öffnet am Handy direkt die Auswahl mit Mail, WhatsApp und Co.
const touch = matchMedia("(pointer:coarse)").matches
const canShare = touch && !!navigator.canShare?.({ files: [new File([""], "a.pdf", { type: "application/pdf" })] })
async function share(name, data) {
  say("")
  try { await navigator.share({ files: [new File([data], pdfName(name), { type: "application/pdf" })] }) }
  catch (e) { if (e.name !== "AbortError") say(T.shareFailed) }
}

// ---- Ergebnis ----
function finish() {
  urls.forEach(URL.revokeObjectURL); urls = []
  const one = results.length === 1 ? results[0] : null
  $("results").replaceChildren(...results.map(j => card(j, !one)))
  const good = results.filter(j => j.res)
  $("dh").textContent = !good.length ? T.failed : one ? (one.res.parts ? T.doneParts(one.res.parts.length) : T.done) : T.doneMany(good.length)
  const single = one?.res && !one.res.parts && !one.res.kept
  $("saveBtn").hidden = !single; $("msg").hidden = true
  $("saveBtn").onclick = () => store(one.name, one.res.out)
  $("shareBtn").hidden = !single || !canShare
  $("shareBtn").onclick = () => share(one.name, one.res.out)
  $("saveBtn").classList.toggle("second", single && canShare)
  show("done")
}
function card(j, multi) {
  const box = el("article", { className: "res" }), r = j.res
  if (multi) box.append(el("h2", { textContent: j.files[0].file.name, style: "overflow-wrap:anywhere" }))
  if (!r) { box.append(el("p", { className: "bad", textContent: T.err[j.err.code] || T.errOther(j.err.message) })); return box }
  const fits = r.after <= j.opts.limit
  box.append(el("div", {}, el("div", { className: "sum" }, el("div", { className: "num" }, mbn(r.after), el("small", { textContent: "MB" })), fits ? postmark(r.parts ? null : j.mail) : null),
    el("p", { className: "soft", style: "margin-top:10px", textContent: r.kept ? pg(r.pages) : T.before(mb(r.before), pg(r.pages)) })))
  let t = fits ? T.fits(j.mail) : ""
  if (r.kept) t += fits ? T.keptFits : T.keptBig
  else if (r.parts) t += T.split(r.parts.length)
  else if (!fits) t += T.floor
  box.append(el("p", { textContent: t.trim() }))
  const warn = s => box.append(el("p", { className: "warn", textContent: s }))
  if (r.strong) warn(T.warnStrong)
  if (r.differs.length) warn(T.warnDiffers(r.differs.slice(0, 12).join(", "), r.differs.length > 12))
  if (r.parts ? r.parts.some(p => p.size > j.opts.limit) : !fits) warn(T.warnPage)
  if (r.signed && !r.kept) warn(T.warnSigned)
  if (r.unlocked && !r.kept) warn(T.warnUnlocked)
  if (!r.kept) {
    const id = "n" + results.indexOf(j), name = el("input", { type: "text", id, value: j.name, oninput: () => { j.name = name.value }, enterKeyHint: "done" })
    box.append(el("div", { className: "fld" }, el("label", { htmlFor: id, textContent: T.fileName }), name))
    if (r.parts) {
      const list = el("div", { className: "parts" })
      r.parts.forEach((p, i) => { const b = el("button", { type: "button", textContent: canShare ? T.share : T.save, ariaLabel: `${T.part(i + 1)}: ${canShare ? T.share : T.save}` }); b.onclick = () => (canShare ? share : store)(j.name + T.partFile(i + 1, r.parts.length), p.blob)
        list.append(el("div", {}, el("div", {}, el("div", { className: "nm", textContent: T.part(i + 1) }), el("div", { className: "soft small", textContent: `${T.range(p.from, p.to)}, ${mb(p.size)}` })), b)) })
      box.append(list)
      const b = el("button", { type: "button", className: "link", textContent: T.saveWhole(mb(r.after)) }); b.onclick = () => store(j.name, r.out)
      box.append(el("div", { style: "display:grid" }, !j.opts.strong && r.images ? el("button", { type: "button", className: "link", textContent: T.ratherOne, onclick: () => run(true, j) }) : null, b))
    } else if (multi) { const b = el("button", { type: "button", className: "go", textContent: canShare ? T.share : T.save }); b.onclick = () => (canShare ? share : store)(j.name, r.out); box.append(b) }
    box.append(compare(j))
  }
  return box
}
// Poststempel neben der Größe
function postmark(limit) {
  const t = document.createElement("template")
  t.innerHTML = `<svg class="mark" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="56"/><circle cx="60" cy="60" r="49" stroke-dasharray="2 4"/><path d="M14 42h92M14 74h92"/><text x="60" y="67" font-size="25">${T.stamp[0]}</text><text x="60" y="92" font-size="13">${limit ? `${T.stamp[1]} ${limit} MB` : ""}</text><text x="60" y="33" font-size="12">PDF4Mail</text></svg>`
  return t.content.firstChild
}
// Vorher und nachher für jede Seite. Gezeichnet wird nur, was gerade zu sehen ist, und die Seite danach.
let uid = 0
function compare(j) {
  const n = ++uid, total = j.res.pages, shots = new Map()
  let i = 0, side = 1, busy = false
  const img = el("img", { alt: "" }), view = el("div", { className: "view", tabIndex: 0, title: T.zoom }, img), label = el("div", { className: "pos", ariaLive: "polite" })
  const slide = el("input", { type: "range", min: 1, max: total, value: 1, ariaLabel: T.jump })
  const source = p => { let k = 0; while (p >= j.files[k].pages) p -= j.files[k++].pages; return { f: j.files[k], k, p } }
  const job = (p, s) => { if (s) return { view: `${n}-neu`, blob: j.res.out, page: p }; const o = source(p); return { view: `${n}-${o.k}`, blob: o.f.file, password: o.f.password, page: o.p } }
  const key = (p, s) => p + "/" + s
  async function load() { // immer nur ein Auftrag, danach zählt, was dann zu sehen ist
    if (busy) return
    const next = [[i, side], [i + 1, side], [i, 1 - side]].find(([p, s]) => p < total && !shots.has(key(p, s)))
    if (!next) return
    busy = true
    let u = null
    try { u = URL.createObjectURL(await ask(job(...next))); urls.push(u) } catch { /* bleibt null */ }
    busy = false
    if (!view.isConnected) return
    shots.set(key(...next), u)
    for (const [k, old] of shots) { if (shots.size <= 12) break; const [p] = k.split("/"); if (Math.abs(p - i) > 1) { shots.delete(k); if (old) { URL.revokeObjectURL(old); urls.splice(urls.indexOf(old), 1) } } }
    paint(); load()
  }
  function paint() {
    const u = shots.get(key(i, side)), o = source(i)
    label.replaceChildren(el("div", { style: "font-weight:500", textContent: T.pageOf(i + 1, total) }), ...(j.files.length > 1 ? [el("div", { className: "soft small src", textContent: T.from(o.f.file.name, o.p + 1) })] : []))
    prev.disabled = !i; next.disabled = i === total - 1; slide.value = i + 1
    view.classList.toggle("wait", u === undefined); view.classList.toggle("none", u === null)
    if (u) { if (img.src !== u) img.src = u; img.alt = T.alt(i + 1, side) }
  }
  const go = p => { p = Math.min(total - 1, Math.max(0, p)); if (p === i) return; i = p; view.classList.remove("z"); view.scrollTo(0, 0); paint(); load() }
  view.onclick = e => {
    const b = img.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height
    if (view.classList.toggle("z")) { const c = img.getBoundingClientRect(); view.scrollTo(x * c.width - view.clientWidth / 2, y * c.height - view.clientHeight / 2) }
  }
  view.onkeydown = e => { if (e.key === "Enter") view.classList.toggle("z"); const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d && !view.classList.contains("z")) { e.preventDefault(); go(i + d) } }
  let from
  view.addEventListener("touchstart", e => { from = e.touches.length === 1 && !view.classList.contains("z") ? e.touches[0] : null }, { passive: true })
  view.addEventListener("touchend", e => { if (!from) return; const t = e.changedTouches[0], dx = t.clientX - from.clientX, dy = t.clientY - from.clientY; if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) go(i - Math.sign(dx)) })
  slide.oninput = () => go(slide.value - 1)
  const opt = (t, v) => el("label", {}, el("input", { className: "sr", type: "radio", name: "cmp" + n, checked: side === v, onchange: () => { side = v; paint(); load() } }), el("span", { textContent: t }))
  const prev = el("button", { type: "button", className: "ic", ariaLabel: T.prev, onclick: () => go(i - 1) }, icon("M15 5l-7 7 7 7")), next = el("button", { type: "button", className: "ic", ariaLabel: T.next, onclick: () => go(i + 1) }, icon("M9 5l7 7-7 7"))
  paint(); setTimeout(load)
  return el("div", { className: "look" }, el("h2", { textContent: T.readable }), el("div", { className: "two" }, opt(T.sideBefore, 0), opt(T.sideAfter, 1)),
    total > 1 ? el("div", { className: "nav" }, prev, label, next) : null, total > 2 ? slide : null,
    view, el("p", { className: "soft small", textContent: total > 1 ? T.zoomHint : T.zoomHintOne }))
}
settings(); boot()
try { localStorage.setItem("pdf4mail-lang", lang) } catch {}
document.querySelector("[data-lang]").onclick = e => { try { localStorage.setItem("pdf4mail-lang", e.currentTarget.dataset.lang) } catch {} }

// ---- App: offline, installieren, PDFs aus anderen Apps ----
// Eine neue Version wird nur übernommen, solange auf dieser Seite noch nichts getan wurde, sonst beim nächsten Laden
if ("serviceWorker" in navigator) {
  let used = false, asked = false
  for (const t of ["pointerdown", "keydown", "drop"]) addEventListener(t, () => { used = true }, { capture: true, once: true })
  const fresh = () => !used && !files.length && !location.search.includes("shared")
  // Erst wenn alles geladen ist: Solange die alte Version noch Dateien ausliefert, bleibt die Übernahme in Chromium hängen
  const offer = async w => {
    await loaded; await new Promise(ok => setTimeout(ok, 500))
    if (w?.state === "installed" && navigator.serviceWorker.controller && fresh()) { asked = true; w.postMessage("update") }
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (asked && fresh()) location.reload() })
  navigator.serviceWorker.register(new URL("sw.js", import.meta.url)).then(reg => {
    offer(reg.waiting)
    reg.addEventListener("updatefound", () => { const w = reg.installing; w.addEventListener("statechange", () => { offer(w) }) })
  }).catch(() => {})
}
const standalone = matchMedia("(display-mode:standalone)").matches || navigator.standalone
const mine = device(navigator.userAgent, navigator.maxTouchPoints), how = $("others").querySelector(`[data-os=${mine.os}]`)
if (mine.other) how.querySelector(".warn").hidden = false
$("mine").append(how); $("mine").hidden = false
$("app").hidden = $("toApp").hidden = !!standalone
if (["ios", "ios-chrome", "android", "samsung"].includes(mine.os)) $("toApp").textContent = T.toHome
// Manche Browser bieten einen direkten Dialog an, sonst hilft die Anleitung
let prompt
const install = async () => { const p = prompt; prompt = null; $("install").hidden = true; await p.prompt() }
addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; $("install").hidden = false })
addEventListener("appinstalled", () => { $("app").hidden = $("toApp").hidden = true })
$("install").onclick = install
$("toApp").onclick = () => { if (prompt) return install(); $("app").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); $("app").querySelector("h2").focus({ preventScroll: true }) }

if (location.search.includes("shared")) {
  history.replaceState(null, "", "./")
  try { // vom Service Worker abgelegte Dateien übernehmen und dort löschen
    const box = await caches.open("pdf4mail-shared"), got = []
    for (const k of await box.keys()) {
      const res = await box.match(k)
      got.push(new File([await res.blob()], decodeURIComponent(res.headers.get("x-name")), { type: "application/pdf" }))
      await box.delete(k)
    }
    add(got)
  } catch { /* nichts geteilt */ }
}
