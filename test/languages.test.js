import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { strings } from "../app/strings.js"
const app = join(import.meta.dirname, "../app"), en = readFileSync(join(app, "index.html"), "utf8"), de = readFileSync(join(app, "de/index.html"), "utf8")
const shape = o => Object.entries(o).map(([k, v]) => k + ":" + (v && typeof v === "object" ? shape(v) : typeof v)).join()

test("beide Sprachen haben dieselben Texte", () => assert.equal(shape(strings.en), shape(strings.de)))
test("beide Seiten haben denselben Aufbau", () => {
  const tags = h => [...h.replace(/<span class="nb">(.*?)<\/span>/g, "$1").replace(/<script src="lang.js"><\/script>/, "").matchAll(/<(\/?\w+)(?:[^>]*? id="(\w+)")?/g)].map(m => m[1] + "#" + (m[2] ?? ""))
  assert.deepEqual(tags(en), tags(de))
})
test("alle verlinkten Dateien gibt es, auch im Offline-Speicher", () => {
  for (const [page, html] of [["index.html", en], ["de/index.html", de]])
    for (const [, p] of html.matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(existsSync(join(app, dirname(page), p)), page + ": " + p)
  const list = readFileSync(join(app, "sw.js"), "utf8").match(/FILES = \[([\s\S]*?)\]/)[1]
  for (const [, p] of list.matchAll(/"([^"]+)"/g)) assert.ok(existsSync(join(app, p)), "sw.js: " + p)
})
