# Private PDF Studio

**Edit privately. Process locally.**

A production-quality PDF editor that runs entirely in the browser. Merge, split, reorder, annotate,
sign, fill forms, watermark and permanently redact — with no server, no account, and no upload step.

The privacy claim is architectural rather than a policy: there is no backend to send a document to.
The application is a set of static files. Everything from parsing to export happens in the tab.


> **🌐 Web App:** [https://private-pdf-studio.vercel.app](https://private-pdf-studio.vercel.app)  
> **🪟 Windows Download:** [private-pdf-studio-windows.zip](https://github.com/Shauurrya/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-windows.zip)  
> **📱 Android Download:** [private-pdf-studio-android.apk](https://github.com/Shauurrya/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-android.apk)  
> **📦 Latest Release:** [GitHub Release v1.0.0](https://github.com/Shauurrya/private-pdf-studio/releases/tag/v1.0.0)

---

## Contents

- [Why this exists](#why-this-exists)
- [Features](#features)
- [Architecture](#architecture)
- [Privacy model](#privacy-model)
- [Redaction, precisely](#redaction-precisely)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Installation](#installation)
- [Development](#development)
- [Testing](#testing)
- [Production build](#production-build)
- [Vercel deployment](#vercel-deployment)
- [PWA](#pwa)
- [Android / Capacitor](#android--capacitor)
- [GitHub Actions](#github-actions)
- [Security](#security)
- [Performance](#performance)
- [Known limitations](#known-limitations)
- [Future improvements](#future-improvements)

---

## Why this exists

Most online PDF tools upload your document to a server. For a contract, a payslip or a medical
record, that is a meaningful thing to be asked to do — and it is usually unnecessary, because
browsers have been able to parse and write PDFs for years.

This project is the counter-example: a full-featured editor where the document never leaves the
device, built to the standard of something you would actually use rather than a demo.

## Features

**Viewing**
- Virtualised rendering — only pages near the viewport are rasterised, so a 500-page document costs
  the same in canvases as a 5-page one
- Zoom 25%–400%, fit-width, fit-page, actual size; pinch-zoom and Ctrl+wheel
- Thumbnail rail, page navigation, fullscreen, light/dark/system themes

**Page management**
- Drag or keyboard reordering, delete, duplicate, rotate, insert blank pages (A4/Letter/Legal/A3/A5/
  Tabloid/custom), extract ranges, multi-select with Shift and Ctrl

**Merge and split**
- Combine any number of documents; page sizes, orientations and per-page rotation are preserved
- Split by range (`1-5`, `1,3,7`, `1-3,8-10`), one file per page, or fixed-size chunks

**Editing**
- Text boxes with the standard-14 fonts, size, weight, style, alignment, colour, background
- Freehand pen and highlighter, rectangles, ellipses, lines, arrows, sticky notes
- Text markup: highlight, underline, strikethrough
- Image placement (PNG/JPEG/WebP, converted on-device) with crop
- Signature pad with per-stroke undo, transparent PNG output, and reusable saved signatures

**Documents**
- AcroForm filling: text, multiline, checkbox, radio, dropdown, list — with optional flattening
- Metadata viewing and editing, plus a thorough "remove metadata" that also strips the XMP packet
- Text and image watermarks, tiled or anchored, over or **behind** page content
- Full-text search with match highlighting, and an honest message for scanned documents

**Redaction**
- Two clearly separated modes, with the trade-off stated at the point of use
- Automatic post-export verification that the redacted text is genuinely unextractable

**Infrastructure**
- Undo/redo with gesture coalescing, crash recovery via IndexedDB, recent documents
- Command palette (Ctrl+K), full keyboard shortcut coverage, batch processing
- Installable PWA with offline support; Android packaging via Capacitor

## Architecture

```
                              USER DEVICE
                                   │
                                   ▼
                          File picker / drag-drop
                                   │
                                   ▼
                     Validation (magic bytes, size, MIME)
                                   │
                                   ▼
                             Browser memory
                                   │
                    ┌──────────────┴──────────────┐
                    ▼                             ▼
                 PDF.js                        pdf-lib
           (Web Worker: parse,             (main thread:
            render, text layer)             write, embed)
                    │                             │
                    ▼                             ▲
             Canvas / ImageBitmap                 │
                    │                             │
                    ▼                             │
              Editor state ─────────────────------┘
         (pages, objects, forms, metadata)
                    │
                    ▼
              Export pipeline
                    │
                    ▼
                 Blob / PDF
                    │
                    ▼
              Local download
```

No arrow leaves the device boundary.

### The three-layer split

The single most important structural decision is what lives where:

| Layer | Holds | Why |
|---|---|---|
| **Source registry** (`lib/pdf/loader.ts`) | Live `PDFDocumentProxy` handles | Not serialisable, must be explicitly destroyed. Never touches React state. |
| **Document store** (`store/documentStore.ts`) | Pages, objects, metadata, form values | Plain, cloneable data. Cheap to snapshot, safe to persist. |
| **UI store** (`store/uiStore.ts`) | Zoom, selection, open panels, tool | Not undoable. Mixing it with the document is what makes undo feel wrong. |

Binary payloads are in none of them: images and signatures live in IndexedDB behind an `AssetId`,
and the source PDF bytes stay in the pdf.js worker.

That split is what makes undo cheap. A history entry is a snapshot of the document slice, which is
an array copy sharing every unchanged element by reference — a 4 MB photo is one string in every
snapshot that contains it, not four megabytes.

### The coordinate system

Four coordinate spaces are in play, and conflating them is the classic source of "the signature is
30 points off, but only on rotated pages". They are **branded TypeScript types**, so passing a
screen point where a PDF point is expected is a compile error:

| Space | Origin | Units | Y axis |
|---|---|---|---|
| `screen` | Top-left of the scroll container | CSS px | Down |
| `canvas` | Canvas backing store | Device px | Down |
| `page` | Top-left of the page as displayed | PDF points | Down |
| `pdf` | Bottom-left of the unrotated media box | PDF points | Up |

Every conversion lives in `lib/coordinates`. Two rotations are tracked separately and never
confused: the page's authored `/Rotate`, and the rotation the user applied. Objects are stored
relative to the former only, so rotating a page rotates its annotations along with it for free —
the export just writes `/Rotate = intrinsic + user`.

The derivations are written out in the source, and 25 tests pin them down, including hand-checked
corner mappings for all four intrinsic rotations.

### The export pipeline

```
Validate → Load sources → Fill/flatten forms → Assemble pages
        → Rasterise where required → Watermark → Draw objects
        → Metadata → Serialise → Verify redactions → Blob
```

Two decisions worth knowing:

**In-place vs assemble.** When the document came from one file, the source is edited in place. When
several files are involved, pages are copied into a new document. This matters because pdf-lib's
`copyPages` moves a page's content but not the catalog's `/AcroForm` — copying a form document
yields fields that render but are no longer fillable. Editing in place keeps the form, the outlines
and the named destinations. When assembly is unavoidable, any form is force-flattened so the values
are at least painted onto the page, and the user is told.

**The original is never mutated.** Source bytes are pulled fresh from the pdf.js worker on every
export, so a failure halfway through leaves the open document exactly as it was.

## Privacy model

| Claim | What actually backs it |
|---|---|
| Local processing | pdf.js parses and renders in a Web Worker; pdf-lib writes the output. Neither touches the network. |
| No upload | There is no backend. The CSP restricts `connect-src` to the app's own origin. |
| No account | No auth, no identity, no analytics, no third-party script, no cookie. |
| Local storage | Recovery snapshots, saved signatures, placed images, recent list and preferences, all in this browser and all erasable from one button. |

You can verify the second row in about thirty seconds: open the network panel, load a PDF, edit it
and export. Nothing carries your document.

**What this does not protect against**, stated because a privacy feature that overstates its scope
is worse than none: a malicious browser extension (which can read any page you open), a compromised
device, whatever you do with the file after exporting, and — on a shared computer — the recovery
snapshots, which is why the clear-data control exists.

## Redaction, precisely

Two genuinely different operations, deliberately not conflated:

### Cover (visual only)

Draws an opaque rectangle. The original text is **still in the file** and can be selected, copied
and searched. This is what most "redaction" tools actually do; here it is labelled as such
everywhere it appears.

### Remove permanently

The page is rendered to a bitmap, the redacted regions are painted out **on that bitmap**, and a new
page containing only that image is written. The original content stream, its text, its fonts and its
annotations are never copied, so there is nothing left to extract.

- **Guarantee:** the redacted text is not recoverable from the exported page, because no text object
  from that page exists in the output.
- **Cost:** the whole page becomes an image. It is no longer searchable or selectable, the file gets
  bigger, and a screen reader can no longer read that page.

**Why not surgically edit the content stream?** Doing it correctly means re-tokenising the stream,
resolving every font's encoding and glyph metrics to determine which glyph operators intersect the
region, then rewriting them — while handling Type3 fonts, clipping paths, XObjects and shading
patterns. Getting it 90% right produces a file that looks redacted and is not, which is worse than
not offering it. Rasterising is coarse, but its guarantee can be verified.

### It is verified, not asserted

After export, the app re-opens the file it just produced and runs text extraction over the redacted
pages using the same path an attacker would. The result is reported to you. If a permanent redaction
does not verify, you get an error telling you not to distribute the file.

This is covered by tests at three levels:

1. `paintRedactions` is tested against a recording canvas context, asserting the page-space →
   bitmap-pixel scaling and the half-pixel inflation that stops a hairline of the original showing
   along a fractional edge.
2. The export is tested to **fail loudly** when rasterisation is impossible, rather than silently
   degrading to a cover redaction that leaves the text in place.
3. A cover redaction is tested to confirm the text **is** still recoverable — by inflating the
   exported content streams and searching both the literal and hex-encoded forms. If that test ever
   starts failing, the UI copy calling it "visual only" has become wrong.

Verified in a real browser during development: after a permanent redaction, text extraction from the
redacted page returns an empty string while the other pages still return their full text.

## Tech stack

| | |
|---|---|
| Framework | Next.js 15 (App Router), React 19 |
| Language | TypeScript 5.9, `strict` + `noUncheckedIndexedAccess`, zero `any` |
| Styling | Tailwind CSS 3.4 over CSS-variable design tokens |
| PDF read/render | pdfjs-dist 4.10 |
| PDF write | pdf-lib 1.17 |
| State | Zustand 5 |
| Storage | IndexedDB via `idb` 8 |
| Drag & drop | `@dnd-kit` |
| Testing | Vitest 2 + Testing Library, 245 tests |
| Icons | lucide-react |

Dependencies are deliberately few. There is no component library, no `clsx`, no `tailwind-merge`,
no date library and no PWA plugin — each of those is a supply-chain surface for an app whose whole
pitch is that nothing phones home.

## Project structure

```
src/
├── app/                      Next.js routes (landing, editor, privacy, offline)
├── components/
│   ├── ui/                   Primitives: Button, Dialog, Fields, ColorPicker, Feedback, Toaster
│   ├── viewer/               PdfViewer, PageCanvas, PageOverlay, ObjectView, SelectionHandles
│   ├── toolbar/              Toolbar, ToolOptions, MobileToolbar, StatusBar
│   ├── sidebar/              Thumbnails, Search, Objects, Forms, Inspector
│   ├── dialogs/              13 dialogs + DialogHost
│   ├── command/              Command palette
│   ├── landing/              Landing hero, architecture diagram
│   ├── pwa/                  Service worker manager, install prompt
│   └── editor/               EditorShell
├── lib/
│   ├── coordinates/          The four coordinate spaces and every conversion
│   ├── pdf/                  loader, renderer, text, fonts, images, draw, forms,
│   │                         metadata, merger, splitter, watermark, redaction, exporter
│   ├── geometry/             Path building, snapping, alignment guides
│   ├── editor/               Object factories
│   ├── storage/              IndexedDB: assets, signatures, recovery, recent, settings
│   ├── platform/             Capacitor bridge (dynamically imported)
│   └── utils/                errors, files, colour, ranges, async, platform, cn
├── hooks/                    Session, layout, thumbnails, search, autosave, shortcuts, theme
├── store/                    documentStore, uiStore, history
├── styles/                   Design tokens
└── test/                     Setup and generated fixtures
```

105 TypeScript files, roughly 25,000 lines.

## Installation

Requires Node 20+ (22 recommended).

```bash
git clone <your-repo-url> private-pdf-studio
cd private-pdf-studio
npm ci
```

`npm ci` runs no postinstall of its own; the pdf.js worker is copied automatically by the `predev`
and `prebuild` hooks.

## Development

```bash
npm run dev
```

Open <http://localhost:3000>. The editor is at `/editor`.

```bash
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm run icons       # regenerate the PNG app icons from the procedural source
```

## Testing

```bash
npm test              # 245 tests
npm run test:watch
npm run test:coverage
npm run bench         # micro-benchmarks
```

Fixtures are generated at run time with pdf-lib rather than checked in as binaries, so each one is
self-documenting and a test can ask for exactly the shape it needs — a 120-page document, mixed page
sizes, a rotated page, a form, a truncated file, a document with no text layer.

What is covered: coordinate conversions and their inverses at every rotation, page-range parsing,
file sniffing and filename sanitisation, colour maths, snapping and resize, text wrapping and
WinAnsi encodability, merge, split, metadata (including a byte-level check that removed values are
not recoverable), form fill/flatten/reset, the export pipeline, redaction planning and painting, and
the store and history.

What is **not** covered, and why: rasterisation needs a real canvas, and jsdom returns no 2D context.
Rather than stub a fake context — which would let a broken rasteriser pass — those tests assert the
property that actually matters (a failed rasterisation fails the export), and the rasteriser itself
was verified in a browser.

## Production build

```bash
npm run build
npm start
```

The build is fully static: five prerendered routes, ~103 kB shared JS, 386 kB first load on the
editor (pdf.js is the bulk of it, and is code-split so the landing page never pays for it).

## Vercel deployment

1. Push the repository to GitHub.
2. In Vercel, **Add New → Project** and import it.
3. Accept the defaults — framework Next.js, build `npm run build`, output `.next`.
4. **No environment variables are required.** There is nothing to configure because there is no
   backend.
5. Deploy.

The `prebuild` hook copies the pdf.js worker into `public/pdfjs/` during the Vercel build, so the
gitignored asset is present in the deployment. Security headers and the CSP come from
`next.config.mjs` and apply automatically.

Or from the CLI:

```bash
npm i -g vercel
vercel
vercel --prod
```

## PWA

Installable on Windows, Android and any browser supporting the install prompt.

- `public/manifest.webmanifest` — icons, theme, and a `file_handlers` entry so the installed app can
  be opened with a `.pdf`
- `public/sw.js` — hand-written service worker: network-first for navigation, cache-first for static
  assets, an offline fallback route, and versioned cache cleanup

**PDF content is never cached.** Only the application shell is. The service worker takes over on
update only when you accept the prompt, so you are never swapped to a new build mid-edit.

Offline capability, stated honestly: once the shell is cached, opening and editing a local PDF and
exporting the result all work with no connection, because none of it needed one. Fonts and CMaps for
unusual encodings are runtime-cached, so a document using a CJK encoding you have not opened before
may render its text incorrectly offline.

## Android / Capacitor

The Android app wraps the **static export**, so the whole application — including the pdf.js worker —
ships inside the APK and runs offline. The privacy guarantee is identical to the web.

```bash
npm ci
npm run export:static      # emits ./out
npx cap add android        # first time only
npx cap sync android
cd android
./gradlew assembleDebug    # gradlew.bat on Windows
```

The APK lands at `android/app/build/outputs/apk/debug/app-debug.apk`.

Prerequisites: JDK 21, Android Studio, SDK platform 34+, build-tools.

For a signed release build:

```bash
keytool -genkey -v -keystore release.keystore -alias pps -keyalg RSA -keysize 2048 -validity 10000
```

Create `android/key.properties`:

```properties
storeFile=../release.keystore
storePassword=<password>
keyAlias=pps
keyPassword=<password>
```

Reference it from a `signingConfigs` block in `android/app/build.gradle`, then:

```bash
cd android && ./gradlew assembleRelease
```

**Never commit the keystore or `key.properties`** — both are already gitignored.

> **Honest status:** the Capacitor configuration, the static export and the native bridge
> (`src/lib/platform/native.ts`, which writes exports to the device's Documents directory and offers
> the share sheet) are all in place and the static export is verified to build. **No APK has been
> built or shipped**, because this environment has no Android SDK. The commands above are the ones
> to run locally. `.github/workflows/android.yml` builds a debug APK in CI on demand.

## GitHub Actions

- **`ci.yml`** — install, lint, typecheck, test with coverage, build, plus a source-byte check.
  Runs on push, PR and manual dispatch, with superseded runs cancelled.
- **`android.yml`** — on a `v*` tag or manual dispatch: static export, `cap sync`, debug APK,
  uploaded as an artifact. It deliberately references no signing secrets.

`scripts/check-source-bytes.mjs` fails the build if any source file contains a stray control byte or
a BOM — a guard added after an escape sequence once materialised as a literal NUL in a regex.

No secrets are used anywhere.

## Security

PDFs are treated as untrusted input throughout.

- **Input validation by content, not by name.** Every import sniffs the magic number; the extension
  and the browser-reported MIME type are both attacker-controlled and neither is trusted.
- **`isEvalSupported: false`.** pdf.js otherwise compiles PDF function objects with `new Function`,
  which is a code-execution surface fed by untrusted input. Disabling it costs some shading
  performance and removes the surface.
- **Strict CSP.** No `unsafe-eval` in production, `object-src 'none'`, `frame-ancestors 'none'`, and
  `connect-src` limited to the app's own origin, so an embedded PDF has nowhere to exfiltrate to.
- **Security headers.** HSTS, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, a restrictive
  `Permissions-Policy`, and COOP/CORP.
- **Filename sanitisation.** Illegal characters, control codes, Windows reserved device names,
  leading dots and length limits are all handled before a download.
- **Size limits.** 512 MB hard cap, with a warning past 80 MB.
- **No `dangerouslySetInnerHTML`** except for the theme bootstrap script, which is a build-time
  constant containing no user data.
- **Few dependencies**, with Dependabot configured.

## Performance

Measured on this machine with `npm run bench` (Node 22):

| Operation | Result |
|---|---|
| `screenToPage` (rotated or not) | ~7.9M ops/sec (0.0001 ms) |
| `pageToPdf` | ~8.1M ops/sec |
| Page-range parse, complex expression | ~117k ops/sec |
| Merge 10 pages | 2.2 ms |
| Merge 50 pages | 61 ms |
| Merge 100 pages | 119 ms |
| Split 50 pages into 3 ranges | 15 ms |

Coordinate conversion runs on every pointer move during a drag; at 0.0001 ms it is free.

The techniques that matter more than raw throughput:

- **Virtualised rendering.** Only pages within one screen of the viewport are mounted.
- **Bounded render concurrency.** At most three pages rasterise at once — each in-flight render holds
  a full-page canvas (~11 MB of RGBA for A4 at 2× DPR), and unbounded fan-out is the fastest route to
  an out-of-memory tab.
- **Cancellation, not abandonment.** A discarded `RenderTask` that is not explicitly cancelled keeps
  decoding images in the worker.
- **Canvases are zeroed on release.** Dropping the DOM reference is not enough on WebKit; the backing
  store is retained until the element is resized to 0×0. This is the biggest single cause of "memory
  climbs while I scroll" in browser PDF viewers.
- **Capped device pixel ratio.** On a 3× phone screen an uncapped ratio makes an A4 canvas ~35 MB.
- **One copy of the document.** pdf.js takes ownership of the bytes it is given, so they live in the
  worker and are pulled back only when needed, rather than being held twice.
- **Yielding loops.** Every long operation yields to the main thread on a time slice, so the UI stays
  responsive during a 100-page export.
- **Print intent for export rasterisation.** pdf.js drives a *display* render with
  `requestAnimationFrame`, which a browser stops delivering to a background tab — an export left in
  the background would stall silently. Print intent continues on microtasks and finishes regardless.

## Known limitations

Stated plainly, because a portfolio project that hides its edges is not worth much.

1. **No OCR.** Scanned pages have no text layer, so search finds nothing there. The app says exactly
   that rather than reporting "no results". The architecture leaves room for a Tesseract.js worker.
2. **Standard-14 fonts only.** Text uses WinAnsi encoding, so Greek, Cyrillic, Hebrew, Arabic and CJK
   cannot be typed into a text box. Unsupported characters are detected up front and reported rather
   than failing at export. `embedFontFile` exists for a user-supplied font file.
3. **Permanent redaction rasterises the whole page**, not just the region. The page stops being
   searchable. This is a deliberate trade for a guarantee that can be verified.
4. **Encrypted PDFs export as images.** pdf.js can decrypt for viewing; pdf-lib cannot re-write
   encrypted content. Those pages are rasterised and the user is told why.
5. **Forms are flattened when documents are merged.** A PDF can only carry one `/AcroForm`; the
   values stay visible but stop being editable.
6. **No password protection on export.** pdf-lib cannot encrypt.
7. **No PDF compression pass.** Exports are not re-optimised.
8. **Very large files.** The 512 MB cap is a browser memory limit, not a design choice. Files past
   ~80 MB are noticeably slower.
9. **No APK has been built here.** See [Android / Capacitor](#android--capacitor).
10. **Cover redaction is not secure**, by definition. It is labelled as such wherever it appears.

## Future improvements

The architecture is designed to absorb these without a rewrite:

- Local OCR through a Tesseract.js worker, producing a text layer that feeds the existing search
- Region-level redaction for simple text-only content streams, falling back to rasterisation
- PDF compression and PDF/A conversion
- Custom font embedding wired into the text tool UI
- OffscreenCanvas rendering in a worker for large documents
- Digital signature verification

---

## Technical interview explanation

> Private PDF Studio is a client-side PDF editor in TypeScript and Next.js. The interesting problems
> were not the features but the constraints.
>
> **The coordinate system.** Four spaces — screen pixels, canvas device pixels, PDF points top-left,
> and PDF user space bottom-left — plus two independent rotations, the page's authored `/Rotate` and
> the user's. I made them branded types so mixing them is a compile error, derived the transforms on
> paper, and pinned them with tests including hand-checked corner mappings for every rotation.
> Storing objects relative to the intrinsic rotation only means rotating a page rotates its
> annotations for free: the export just writes `/Rotate = intrinsic + user`.
>
> **Memory.** pdf.js takes ownership of the buffer you hand it, so keeping your own copy doubles peak
> memory on a 200 MB file. Bytes stay in the worker and come back on demand. Renders are bounded to
> three concurrent and explicitly cancelled, and canvases are resized to 0×0 on release because
> WebKit will not free the backing store otherwise.
>
> **Undo.** Snapshots of the document slice, not the PDF. Because binaries are referenced by id and
> the slice is plain data, a snapshot is an array copy sharing every unchanged element — so 50 steps
> of history costs pointers, not megabytes.
>
> **Redaction** is the part I would want to be asked about. Drawing a black box is not redaction, and
> most tools that call it that are wrong. Doing it properly by editing the content stream means
> resolving font encodings to find which glyph operators intersect a region — get it 90% right and
> you ship a file that looks redacted and isn't. So I rasterise the page and discard the original
> content stream: coarse, honest, and — crucially — verifiable. The export re-opens its own output
> and runs extraction to prove the text is gone.
>
> Throughout, the rule was that the app never claims more than it delivers. "Cover" is labelled
> visual-only, the scanned-document message says OCR is not implemented rather than reporting no
> results, and the privacy page lists what the model does not protect against.

## Suggested resume bullets

- Built a 25,000-line client-side PDF editor (TypeScript, Next.js 15, React 19) performing all
  parsing, rendering and generation in-browser via pdf.js and pdf-lib — no backend, no upload.
- Designed a branded four-space coordinate system handling PDF page rotation, device pixel ratio and
  zoom, eliminating an entire class of placement bugs at compile time; verified by 25 targeted tests.
- Implemented verifiable permanent redaction by page rasterisation, with automated post-export
  verification that re-extracts text from the generated file to prove removal.
- Cut peak memory on large documents by keeping a single copy of the PDF in the worker, bounding
  render concurrency, and explicitly releasing canvas backing stores.
- Built snapshot-based undo/redo with gesture coalescing that stores editor state rather than PDF
  binaries, keeping 50 history steps to pointer-sized cost.
- Shipped an installable offline PWA with a hand-written service worker and Capacitor packaging for
  Android, plus CI running lint, typecheck, 245 tests and a production build.

## Suggested GitHub description

> Privacy-first PDF editor that runs entirely in your browser. Merge, split, sign, annotate, fill
> forms and permanently redact — no server, no upload, no account. TypeScript, Next.js, pdf.js,
> pdf-lib. Installable PWA with Android support.

---

## Licence

MIT.
