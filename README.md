<img src="app/icons/icon.svg" width="96" alt="Briefklein-Symbol: Briefumschlag mit Dokument">

# Briefklein: PDFs für E-Mail verkleinern und zusammenfügen

Briefklein ist eine kostenlose Web-App, die große PDFs klein genug für den E-Mail-Anhang macht. Du nennst die Grenze deines Postfachs, die passende Qualität findet das Programm selbst. **Alles läuft im Browser, keine Datei wird hochgeladen.**

*English: Briefklein is a free, open-source web app that compresses large PDFs to fit an email size limit and merges PDFs, entirely in your browser. No uploads. The interface is in German.*

<p>
  <img src="docs/start.png" width="24%" alt="Startseite mit der Frage: PDF zu groß für die E-Mail?">
  <img src="docs/liste.png" width="24%" alt="Liste mit drei PDFs, die sich durch Ziehen sortieren lassen">
  <img src="docs/fertig.png" width="24%" alt="Ergebnis: ein PDF, das in die E-Mail passt">
</p>

## Was es kann

- **Auf die E-Mail-Grenze verkleinern:** 10, 20, 25, 50 MB oder ein eigener Wert. Dass Anhänge beim Versand um gut ein Drittel wachsen, ist eingerechnet.
- **Mehrere PDFs zu einem machen:** Reihenfolge durch Ziehen. Links, Lesezeichen, Anhänge und ausfüllbare Formularfelder bleiben erhalten.
- **Lesbar bleiben:** Nur Bilder und Scans werden neu berechnet, Text bleibt Text. Danach wird jede Seite automatisch mit dem Original verglichen.
- **Aufteilen, wenn nötig:** Bevor Bilder unleserlich werden, entstehen mehrere PDFs für einzelne E-Mails.
- **Als App nutzen:** Installierbar, funktioniert offline. Am Handy teilst du das Ergebnis direkt an deine Mail-App, unter Android nimmt Briefklein auch PDFs aus anderen Apps entgegen.

Zwei Messwerte mit künstlich erzeugten Test-PDFs bei einer E-Mail-Grenze von 20 MB, gemessen unter Node auf 4 Kernen:

| Datei | Vorher | Nachher | Dauer |
|---|---|---|---|
| Scan, 30 Seiten | 150 MB | 12,4 MB | ca. 39 s |
| Text mit Fotos, 24 Seiten | 284 MB | 4 MB | ca. 44 s |

## Installieren

- **iPhone und iPad:** Seite in Safari öffnen, auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.
- **Android und Computer:** Auf der Startseite „Als App installieren“ wählen, wenn der Browser es anbietet.

Nötig ist ein aktueller Browser (Safari ab 16.4, Chrome, Edge oder Firefox).

## Grenzen

- Digitale Signaturen und Passwortschutz gehen beim Verkleinern verloren. Die App weist darauf hin.
- Die Dateigröße ist durch den Arbeitsspeicher des Geräts begrenzt. Getestet sind bis zu 284 MB je Datei am Computer.
- Große Dateien, die fast nur aus Vektorgrafik bestehen, lassen sich kaum verkleinern, aber aufteilen.

## Selbst betreiben

Es gibt keinen Server-Teil und keine Abhängigkeiten zum Installieren, nur Node ab Version 22 für Test und Vorschau.

```sh
npm start                                  # Vorschau auf http://localhost:8080
npm test                                   # Tests
npm run build -- https://meine-adresse.de/ # fertige Seite in dist/
```

Den Ordner `dist/` kannst du auf jeden Webspace mit HTTPS legen. **Mit GitHub Pages** geht es automatisch: Repository öffentlich machen, unter *Settings → Pages* als Quelle „GitHub Actions“ wählen und den Ablauf „Testen und veröffentlichen“ starten.

## Aufbau

| Pfad | Aufgabe |
|---|---|
| `app/engine.js` | Verkleinern, Zusammenfügen, Aufteilen, Prüfen |
| `app/worker.js` | führt das im Hintergrund aus |
| `app/app.js`, `index.html`, `style.css` | Oberfläche |
| `app/sw.js` | Offline-Betrieb und Empfang geteilter PDFs |
| `scripts/build.js` | Angaben für Suchmaschinen und feste Version |

So findet Briefklein die Qualität: Es misst, wie groß jedes Bild auf der Seite erscheint, probiert an wenigen Bildern mehrere Stufen (300 bis 110 Punkte pro Zoll) und nimmt die beste, die unter die Grenze passt.

## Mitmachen

Fehler und Ideen gern als Issue. Bitte hänge keine vertraulichen PDFs an, Issues sind öffentlich. Bei Änderungen an `engine.js` sollte `npm test` durchlaufen.

## Lizenz

[MIT](LICENSE). Briefklein nutzt [PDFium](https://pdfium.googlesource.com/pdfium/), [pdf-lib](https://github.com/Hopding/pdf-lib), [MozJPEG](https://github.com/mozilla/mozjpeg) und die Schrift [Barlow](https://github.com/jpt/barlow), Lizenztexte in [app/LIZENZEN.txt](app/LIZENZEN.txt).
