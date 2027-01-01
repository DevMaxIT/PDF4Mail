// Erkennt, welche Installations-Anleitung passt. other: Dieser Browser kann es nicht, ein anderer auf dem Gerät schon.
const EMBEDDED = /FBAN|FBAV|Instagram|LinkedInApp|GSA\/|; wv\)/
export function device(ua, touchPoints = 0) {
  if (/CriOS/.test(ua)) return { os: "ios-chrome", other: false }
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return { os: "ios", other: /FxiOS|EdgiOS|OPT\/|DuckDuckGo/.test(ua) || EMBEDDED.test(ua) || !/Safari\//.test(ua) }
  if (/Android/.test(ua)) return { os: /SamsungBrowser/.test(ua) ? "samsung" : "android", other: EMBEDDED.test(ua) }
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return { os: "mac", other: false }
  return { os: "desktop", other: /Firefox/.test(ua) }
}
