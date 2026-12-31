<img src="app/icons/icon.svg" width="96" alt="PDF4Mail icon: postage stamp with a document and a 4">

**English** | [Deutsch](README.de.md)

# PDF4Mail: shrink and merge PDFs for email

PDF4Mail is a free web app that makes large PDFs small enough to attach to an email. You choose your mailbox limit and the app finds the best quality that fits. **Everything runs in your browser. No file is ever uploaded.**

<p>
  <img src="docs/en-start.png" width="24%" alt="Start screen asking: PDF too big for email?">
  <img src="docs/en-list.png" width="24%" alt="List of three PDFs that can be reordered by dragging">
  <img src="docs/en-done.png" width="24%" alt="Result: one PDF that fits the email limit">
</p>

## Features

- **Shrink to an email limit:** 10, 20, 25, 50 MB or your own value. Attachments grow by about a third when sent, and the app allows for that.
- **Merge several PDFs into one:** Drag to reorder. Links, bookmarks, attachments and fillable form fields are kept.
- **Stay readable:** Only images and scans are recompressed, text stays text. Every page is then compared with the original automatically.
- **Split when needed:** Before images become unreadable, the PDF is split into parts for separate emails.
- **English and German:** The app follows your browser language, and you can switch at the top.
- **Use it as an app:** Installable and works offline. On phones you can share the result straight to your mail app, and on Android it also accepts PDFs shared from other apps.

Two measurements with synthetic test PDFs and a 20 MB email limit, run in Node on 4 cores:

| File | Before | After | Time |
|---|---|---|---|
| Scan, 30 pages | 150 MB | 12.4 MB | about 39 s |
| Text with photos, 24 pages | 284 MB | 4 MB | about 44 s |

## Install

The page detects your device and shows matching steps under "PDF4Mail as an app".

- **iPhone and iPad:** Open the page in Safari, tap Share, then "Add to Home Screen".
- **Android and desktop:** Choose "Install as app" on the start screen if your browser offers it.

You need a current browser (Safari 16.4 or later, Chrome, Edge or Firefox).

## Limitations

- Digital signatures and password protection are lost when a PDF is shrunk. The app tells you when this happens.
- File size is limited by your device's memory. Files up to 284 MB have been tested on a computer.
- Large files made up almost entirely of vector graphics barely shrink, but they can be split.

## Run it yourself

There is no server part and nothing to install except Node 22 or later for tests and preview.

```sh
npm start                              # preview at http://localhost:8080
npm test                               # tests
npm run build -- https://example.com/  # finished site in dist/
```

You can host the `dist/` folder on any HTTPS web space. **GitHub Pages** works automatically: make the repository public, choose "GitHub Actions" as the source under *Settings → Pages*, and run the workflow "Test and publish".

## Project layout

| Path | Purpose |
|---|---|
| `app/engine.js` | shrinking, merging, splitting, checking |
| `app/worker.js` | runs the engine in the background |
| `app/app.js`, `style.css` | user interface |
| `app/index.html`, `de/index.html`, `strings.js` | English and German text |
| `app/sw.js` | offline support and receiving shared PDFs |
| `scripts/build.js` | search engine metadata and version stamp |

How the quality is chosen: the app measures how large each image appears on the page, tries several levels (300 down to 110 dpi) on a few images, and picks the best one that stays under the limit.

## Contributing

Bug reports and ideas are welcome as issues, in English or German. Please don't attach confidential PDFs, because issues are public. If you change `engine.js`, make sure `npm test` passes.

## License

[MIT](LICENSE). PDF4Mail uses [PDFium](https://pdfium.googlesource.com/pdfium/), [pdf-lib](https://github.com/Hopding/pdf-lib), [MozJPEG](https://github.com/mozilla/mozjpeg) and the [Barlow](https://github.com/jpt/barlow) typeface. License texts are in [app/LICENSES.txt](app/LICENSES.txt).
