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

const texts = {
  en: { page: "index.html", url: site, og: "og.png", locale: "en_US", alt: "PDF4Mail: PDF too big for email? Shrink and merge, no upload",
    features: ["Shrink a PDF to an email size limit", "Merge several PDFs", "Split a PDF into parts", "Runs in the browser without upload", "Works offline"] },
  de: { page: "de/index.html", url: site + "de/", og: "og.de.png", locale: "de_DE", alt: "PDF4Mail: PDF zu groß für die E-Mail? Verkleinern und zusammenfügen, ohne Upload",
    features: ["PDF auf eine E-Mail-Grenze verkleinern", "Mehrere PDFs zusammenfügen", "PDF in Teile aufteilen", "Verarbeitung im Browser ohne Upload", "Offline nutzbar"] },
}
const plain = s => s.replace(/<[^>]+>/g, "")
for (const [lang, t] of Object.entries(texts)) {
  edit(t.page, html => {
    const pick = re => html.match(re)[1], title = pick(/<title>(.*?)<\/title>/), text = pick(/<meta name="description" content="(.*?)">/)
    const faq = [...html.matchAll(/<summary>(.*?)<\/summary><p>(.*?)<\/p>/g)].map(m => ({ "@type": "Question", name: plain(m[1]), acceptedAnswer: { "@type": "Answer", text: plain(m[2]) } }))
    const data = { "@context": "https://schema.org", "@graph": [
      { "@type": "WebApplication", "@id": t.url + "#app", name: "PDF4Mail", url: t.url, description: text, inLanguage: lang, applicationCategory: "UtilitiesApplication", operatingSystem: "Any",
        browserRequirements: "WebAssembly", image: site + "icons/icon-512.png", isAccessibleForFree: true, offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" }, license: "https://opensource.org/license/mit", featureList: t.features },
      { "@type": "FAQPage", "@id": t.url + "#faq", inLanguage: lang, mainEntity: faq },
    ] }
    const meta = (p, c) => `<meta property="og:${p}" content="${c}">`
    return html.replace("</head>", `<link rel="canonical" href="${t.url}">
<link rel="alternate" hreflang="en" href="${texts.en.url}"><link rel="alternate" hreflang="de" href="${texts.de.url}"><link rel="alternate" hreflang="x-default" href="${site}">
${meta("type", "website")}${meta("locale", t.locale)}${meta("site_name", "PDF4Mail")}${meta("title", title)}${meta("description", text)}${meta("url", t.url)}
${meta("image", site + t.og)}${meta("image:width", 1200)}${meta("image:height", 630)}${meta("image:alt", t.alt)}
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>
</head>`)
  })
  cpSync(join(root, "docs", t.og), join(out, t.og))
}
writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${site}sitemap.xml\n`)
writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.values(texts).map(t => `<url><loc>${t.url}</loc><lastmod>${day}</lastmod></url>`).join("")}</urlset>\n`)
console.log(`dist/ für ${site} gebaut (${version})`)
