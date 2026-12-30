const $ = i => document.getElementById(i)
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter(k => k != null)); return n }
const mbn = b => b < 1e5 ? "0,1" : (b / 1e6).toLocaleString("de-DE", { maximumFractionDigits: b < 1e8 ? 1 : 0 })
const mb = b => mbn(b) + " MB", pg = n => n + (n === 1 ? " Seite" : " Seiten"), base = n => n.replace(/\.pdf$/i, "")
const icon = d => { const t = document.createElement("template"); t.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return t.content.firstChild }
const ERR = { invalid: "Kein lesbares PDF, wird übersprungen", read: "Nicht lesbar. Liegt die Datei in der Cloud? Dann lade sie zuerst auf dein Gerät.", memory: "Zu groß für den Speicher dieses Geräts. Am Computer klappt es eher.", load: "Das Tool konnte nicht geladen werden. Bitte lade die Seite neu." }

let files = [], results = [], urls = []
function show(id) {
  for (const s of ["start", "list", "run", "done"]) $(s).hidden = s !== id
  $("about").hidden = id !== "start"
  scrollTo(0, 0); $(id).querySelector("h1").focus({ preventScroll: true })
}

// ---- Rechenkern ----
let worker, seq = 0, dead = false
const open = new Map()
function boot() {
  worker = new Worker(new URL("worker.js", import.meta.url), { type: "module" })
  worker.onmessage = ({ data: d }) => {
    if (d.type === "error" && d.id == null) return fail({ code: "load" }, true)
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
  if (forGood) { $("info").textContent = ERR.load; $("info").style.fontWeight = 600 }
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
  $("calc").textContent = `${joining() || ready().length < 2 ? "Das fertige PDF" : "Jedes PDF"} wird höchstens ${mb(limit())} groß. Beim Versand wächst ein Anhang um gut ein Drittel, so bleibt die E-Mail unter ${mail()} MB.`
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
  const sub = f.busy ? "wird gelesen …" : pw ? (f.err.wrong ? "Passwort stimmt nicht" : "Passwort nötig") : f.err ? ERR[f.err.code] || "Fehler beim Lesen, wird übersprungen" : `${pg(f.pages)}, ${mb(f.file.size)}`
  const rm = el("button", { type: "button", className: "ic", ariaLabel: f.file.name + " entfernen", onclick: () => { files.splice(files.indexOf(f), 1); f.li.remove(); if (f.thumb) URL.revokeObjectURL(f.thumb); files.length ? draw() : show("start") } }, icon("M6 6l12 12M18 6L6 18"))
  const grip = el("button", { type: "button", className: "ic grip", ariaLabel: `${f.file.name} verschieben, Pfeiltasten hoch und runter` }, icon("M5 9h14M5 15h14"))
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
    const inp = el("input", { type: "password", autocomplete: "off", required: true, placeholder: "Passwort", ariaLabel: "Passwort für " + f.file.name })
    const form = el("form", {}, inp, el("button", { textContent: "Öffnen" }))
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
}
function draw() {
  const ok = ready(), many = ok.length > 1, busy = files.some(f => f.busy), pw = files.some(f => f.err?.code === "password")
  $("lh").textContent = files.length === 1 ? "Dein PDF" : `${files.length} PDFs`
  files.forEach(f => { f.grip.hidden = files.length < 2; f.li.classList.toggle("solo", files.length < 2) })
  $("sortHint").hidden = !joining(); $("mode").hidden = !many
  $("more").textContent = files.length > 1 ? "Weitere PDFs hinzufügen" : "Noch ein PDF dazunehmen"
  $("go").disabled = busy || pw || !ok.length || dead
  $("go").textContent = busy ? "Dateien werden gelesen …" : pw ? "Erst Passwort eingeben" : joining() ? `${ok.length} PDFs zusammenfügen` : many ? `${ok.length} PDFs verkleinern` : "Verkleinern"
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
const PH = { read: ["Seiten werden gelesen", 0, 25], sample: ["Beste Qualität wird gesucht", 25, 50], images: ["Bilder werden verkleinert", 50, 88], save: ["PDF wird gebaut", 88, 90], check: ["Jede Seite wird mit dem Original verglichen", 90, 96], split: ["PDF wird aufgeteilt", 96, 100] }
let turn = 0
async function run(strong, only) {
  const me = ++turn, list = ready(), join = joining()
  const jobs = only ? [only] : join ? [{ files: list, join }] : list.map(f => ({ files: [f], join: false }))
  const opts = { limit: limit(), gray: $("gray").checked, strong: !!strong }, m = mail()
  show("run")
  for (const [i, job] of jobs.entries()) {
    let top = 0
    const paint = v => { top = Math.max(top, v); const all = (i + top / 100) / jobs.length * 100; $("pct").textContent = Math.floor(all) + " %"; $("bar").style.width = all + "%" }
    paint(0); $("stat").textContent = "Es geht los"
    Object.assign(job, { res: null, err: null, opts, mail: m, name: job.name || (job.join ? "PDF_gesamt" : base(job.files[0].file.name) + "_klein") })
    try {
      job.res = await ask({ files: job.files.map(f => ({ file: f.file, password: f.password })), opts }, d => {
        const [t, a, b] = PH[d.phase]; paint(a + (b - a) * d.part)
        $("stat").textContent = (jobs.length > 1 ? `Datei ${i + 1} von ${jobs.length}: ` : "") + t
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
const pdfName = name => (name.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\.pdf$/i, "") || "Dokument") + ".pdf"
function store(name, data) {
  const u = URL.createObjectURL(data)
  el("a", { href: u, download: pdfName(name) }).click()
  setTimeout(() => URL.revokeObjectURL(u), 60000)
  say("Gespeichert.")
}
// Teilen öffnet am Handy direkt die Auswahl mit Mail, WhatsApp und Co.
const touch = matchMedia("(pointer:coarse)").matches
const canShare = touch && !!navigator.canShare?.({ files: [new File([""], "a.pdf", { type: "application/pdf" })] })
async function share(name, data) {
  say("")
  try { await navigator.share({ files: [new File([data], pdfName(name), { type: "application/pdf" })] }) }
  catch (e) { if (e.name !== "AbortError") say("Teilen hat nicht geklappt. Speichere das PDF und hänge es dann an.") }
}

// ---- Ergebnis ----
function finish() {
  urls.forEach(URL.revokeObjectURL); urls = []
  const one = results.length === 1 ? results[0] : null
  $("results").replaceChildren(...results.map(j => card(j, !one)))
  const good = results.filter(j => j.res)
  $("dh").textContent = !good.length ? "Das hat nicht geklappt" : one ? (one.res.parts ? `In ${one.res.parts.length} Teilen fertig` : "Fertig") : `${good.length} PDFs fertig`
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
  if (!r) { box.append(el("p", { className: "bad", textContent: ERR[j.err.code] || "Unerwarteter Fehler: " + j.err.message })); return box }
  const fits = r.after <= j.opts.limit
  box.append(el("div", {}, el("div", { className: "num" }, mbn(r.after), el("small", { textContent: "MB" })),
    el("p", { className: "soft", style: "margin-top:10px", textContent: r.kept ? pg(r.pages) : `vorher ${mb(r.before)}, ${pg(r.pages)}` })))
  let t = fits ? `Passt in eine E-Mail bis ${j.mail} MB.` : ""
  if (r.kept) t += fits ? " Die Datei war schon klein genug, du kannst das Original verschicken." : "Diese Datei lässt sich nicht verkleinern, ihre Größe steckt nicht in den Bildern."
  else if (r.parts) t += `Kleiner würden die Bilder unscharf. Deshalb gibt es ${r.parts.length} Teile, schick jeden in einer eigenen E-Mail.`
  else if (!fits) t += "Kleiner geht es nicht."
  box.append(el("p", { textContent: t.trim() }))
  const warn = s => box.append(el("p", { className: "warn", textContent: s }))
  if (r.strong) warn("Die Bilder sind stark verkleinert. Schau unten nach, ob kleine Schrift noch lesbar ist.")
  if (r.differs.length) warn(`Bitte prüfen: Seite ${r.differs.slice(0, 12).join(", ")}${r.differs.length > 12 ? " und weitere" : ""} sieht anders aus als im Original.`)
  if (r.parts ? r.parts.some(p => p.size > j.opts.limit) : !fits) warn("Mindestens eine Seite allein ist zu groß für die E-Mail. Verschicke dafür besser einen Link.")
  if (r.signed && !r.kept) warn("Die digitale Signatur gilt nur im Original. Heb es auf.")
  if (r.unlocked && !r.kept) warn("Das neue PDF hat keinen Passwortschutz mehr.")
  if (!r.kept) {
    const id = "n" + results.indexOf(j), name = el("input", { type: "text", id, value: j.name, oninput: () => { j.name = name.value }, enterKeyHint: "done" })
    box.append(el("div", { className: "fld" }, el("label", { htmlFor: id, textContent: "Dateiname" }), name))
    if (r.parts) {
      const list = el("div", { className: "parts" })
      r.parts.forEach((p, i) => { const b = el("button", { type: "button", textContent: canShare ? "Teilen" : "Speichern", ariaLabel: `Teil ${i + 1} ${canShare ? "teilen" : "speichern"}` }); b.onclick = () => (canShare ? share : store)(`${j.name}_Teil-${i + 1}-von-${r.parts.length}`, p.blob)
        list.append(el("div", {}, el("div", {}, el("div", { className: "nm", textContent: "Teil " + (i + 1) }), el("div", { className: "soft small", textContent: `${p.from === p.to ? "Seite " + p.from : `Seiten ${p.from} bis ${p.to}`}, ${mb(p.size)}` })), b)) })
      box.append(list)
      const b = el("button", { type: "button", className: "link", textContent: `Als ein PDF mit ${mb(r.after)} speichern` }); b.onclick = () => store(j.name, r.out)
      box.append(el("div", { style: "display:grid" }, !j.opts.strong && r.images ? el("button", { type: "button", className: "link", textContent: "Lieber ein einziges PDF, auch wenn Bilder unschärfer werden", onclick: () => run(true, j) }) : null, b))
    } else if (multi) { const b = el("button", { type: "button", className: "go", textContent: canShare ? "Teilen" : "Speichern" }); b.onclick = () => (canShare ? share : store)(j.name, r.out); box.append(b) }
    if (r.images) box.append(compare(r))
  }
  return box
}
let uid = 0
function compare(r) {
  const n = ++uid, src = r.preview.map(p => [p.before, p.after].map(b => { const u = URL.createObjectURL(b); urls.push(u); return u }))
  let i = src.length > 1 ? 1 : 0, side = 1
  const img = el("img"), view = el("div", { className: "view", tabIndex: 0, title: "Tippen zum Vergrößern" }, img), label = el("span", { style: "font-weight:500" })
  const set = () => { img.src = src[i][side]; img.alt = `Seite ${r.preview[i].page}, ${side ? "nachher" : "vorher"}`; label.textContent = "Seite " + r.preview[i].page }
  view.onclick = e => {
    const b = img.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height
    if (view.classList.toggle("z")) { const c = img.getBoundingClientRect(); view.scrollTo(x * c.width - view.clientWidth / 2, y * c.height - view.clientHeight / 2) }
  }
  view.onkeydown = e => { if (e.key === "Enter") view.classList.toggle("z") }
  const opt = (t, v) => el("label", {}, el("input", { className: "sr", type: "radio", name: "cmp" + n, checked: side === v, onchange: () => { side = v; set() } }), el("span", { textContent: t }))
  const step = d => () => { i = (i + d + src.length) % src.length; set() }
  set()
  return el("div", { className: "look" }, el("h2", { textContent: "Ist alles lesbar?" }), el("div", { className: "two" }, opt("Vorher", 0), opt("Nachher", 1)),
    src.length > 1 ? el("div", { className: "nav" }, el("button", { type: "button", className: "ic", ariaLabel: "Vorige Seite", onclick: step(-1) }, icon("M15 5l-7 7 7 7")), label, el("button", { type: "button", className: "ic", ariaLabel: "Nächste Seite", onclick: step(1) }, icon("M9 5l7 7-7 7"))) : null,
    view, el("p", { className: "soft small", textContent: "Tippe auf die Seite, um sie zu vergrößern." }))
}
settings(); boot()

// ---- App: offline, installieren, PDFs aus anderen Apps ----
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {})
const standalone = matchMedia("(display-mode:standalone)").matches || navigator.standalone
let prompt
addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; $("install").hidden = false })
addEventListener("appinstalled", () => { $("install").hidden = true })
$("install").onclick = async () => { await prompt?.prompt(); $("install").hidden = true }
$("ios").hidden = standalone || !("standalone" in navigator) || !touch

if (location.search.includes("geteilt")) {
  history.replaceState(null, "", "./")
  try { // vom Service Worker abgelegte Dateien übernehmen und dort löschen
    const box = await caches.open("geteilt"), got = []
    for (const k of await box.keys()) {
      const res = await box.match(k)
      got.push(new File([await res.blob()], decodeURIComponent(res.headers.get("x-name")), { type: "application/pdf" }))
      await box.delete(k)
    }
    add(got)
  } catch { /* nichts geteilt */ }
}
