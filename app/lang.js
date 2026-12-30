// Nur auf der englischen Startseite: gemerkte Sprache oder deutscher Browser führt zu de/
(function () {
  var lang
  try { lang = localStorage.getItem("pdf4mail-lang") } catch (e) {}
  if ((lang || navigator.language || "").toLowerCase().startsWith("de")) {
    document.documentElement.dataset.go = "de" // app.js wartet dann
    location.replace("de/" + location.search + location.hash)
  }
})()
