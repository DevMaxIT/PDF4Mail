// Baut die veröffentlichte Fassung: node scripts/build.js https://adresse.de/ [Version]
// Ergänzt alles, was die endgültige Adresse kennen muss: canonical, Vorschaubild, strukturierte Daten, sitemap, robots.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const [, , address, version = String(Date.now())] = process.argv
if (!URL.canParse(address ?? "")) { console.error("Aufruf: node scripts/build.js https://adresse.de/ [Version]"); process.exit(1) }
const site = address.replace(/\/*$/, "/"), root = join(import.meta.dirname, ".."), out = join(root, "dist"), day = new Date().toISOString().slice(0, 10)
rmSync(out, { recursive: true, force: true })
cpSync(join(root, "app"), out, { recursive: true })
const edit = (f, fn) => { const a = readFileSync(join(out, f), "utf8"), b = fn(a); if (a === b) throw new Error(f + " wurde nicht verändert"); writeFileSync(join(out, f), b) }

edit("sw.js", s => s.replace('VERSION = "dev"', `VERSION = ${JSON.stringify(version)}`))
edit("index.html", html => {
  const pick = re => html.match(re)[1], title = pick(/<title>(.*?)<\/title>/), text = pick(/<meta name="description" content="(.*?)">/)
  const faq = [...html.matchAll(/<summary>(.*?)<\/summary><p>(.*?)<\/p>/g)].map(m => ({ "@type": "Question", name: m[1], acceptedAnswer: { "@type": "Answer", text: m[2] } }))
  const data = { "@context": "https://schema.org", "@graph": [
    { "@type": "WebApplication", "@id": site + "#app", name: "Briefklein", url: site, description: text, inLanguage: "de", applicationCategory: "UtilitiesApplication", operatingSystem: "Any",
      browserRequirements: "WebAssembly", image: site + "icons/icon-512.png", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" }, license: "https://opensource.org/license/mit",
      featureList: ["PDF auf eine E-Mail-Grenze verkleinern", "Mehrere PDFs zusammenfügen", "PDF in Teile aufteilen", "Verarbeitung im Browser ohne Upload", "Offline nutzbar"] },
    { "@type": "FAQPage", "@id": site + "#faq", inLanguage: "de", mainEntity: faq },
  ] }
  const meta = (p, c) => `<meta property="og:${p}" content="${c}">`
  return html.replace("</head>", `<link rel="canonical" href="${site}">
${meta("type", "website")}${meta("locale", "de_DE")}${meta("site_name", "Briefklein")}${meta("title", title)}${meta("description", text)}${meta("url", site)}
${meta("image", site + "og.png")}${meta("image:width", 1200)}${meta("image:height", 630)}${meta("image:alt", "Briefumschlag mit Dokumenten auf gelbem Grund")}
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>
</head>`)
})
cpSync(join(root, "docs/og.png"), join(out, "og.png"))
writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`)
writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}</loc><lastmod>${day}</lastmod></url></urlset>\n`)
console.log(`dist/ für ${site} gebaut (${version})`)
