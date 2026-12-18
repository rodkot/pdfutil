# PDFUtil

[Русская версия](README.ru.md)

Open-source (AGPL-3.0) online service for viewing, editing and comparing PDFs.

The same engine, [MuPDF](https://mupdf.com), runs in the browser (`mupdf.js`, WebAssembly) and on the
server (PyMuPDF), so a page looks identical on both sides and edits can be replayed on either.
**Documents are stored only in the user's browser tab.** They survive a reload of the tab (IndexedDB,
scoped to the tab via sessionStorage) and are deleted once the tab is closed. Viewing, editing, comparing,
OCR and PDF → Word all work in the browser. Tools marked for server processing, such as Office → PDF,
PDF → Excel and PDF/A, use an optional **stateless** server. The server processes each upload in a
temporary directory (tmpfs in Docker), returns the result and deletes the directory.
There is no file storage, no job store and no queue on the server.

## Privacy and security

- **Local first.** Password protection (AES-256), removing a password, repair, sanitising, compression,
  PDF → images/text/Markdown, images → PDF, watermarks, page numbers, splitting and every editing mode
  run in the browser. Server tools are marked in the UI and show a notice before anything is uploaded.
- **Browser only mode** (the shield in the toolbar) blocks every request that carries document data;
  server tools and signature timestamps are disabled. The only thing a timestamp ever sends is a hash.
- **Encrypted tab storage.** Documents kept for reloads are encrypted with AES-GCM; the key lives only in
  the tab's sessionStorage, so leftovers after a crash can't be read. Storage can be switched off
  (memory only), and "Erase all data" removes everything from the device.
- **Strict headers.** nginx sends a Content Security Policy that allows no other origins (scripts, the
  WebAssembly module and the worker come from the app itself; network calls only to `/api`),
  `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, HSTS, a restrictive Permissions-Policy.
  API responses are `Cache-Control: no-store`.
- **Server.** No access logs (nginx and uvicorn), read-only container filesystem, tmpfs scratch space,
  no swap for the API container (`memswap_limit`), all capabilities dropped, `no-new-privileges`.
- PDF JavaScript is never executed; links from documents open only for `http(s)` targets.
- The Content Security Policy makes one exception for the CryptoPro CAdES browser extension, whose API script
  the extension injects when signing with keys in CryptoPro CSP.

## Status

| Area | State |
|---|---|
| Viewer: virtualized scroll, zoom (Ctrl+wheel, fit width/page), thumbnails, outline, properties, selectable text layer | ✅ |
| Search: case-insensitive/regex, highlights, results with context | ✅ |
| Bookmarks (outline) editing in the sidebar: add for the current page, rename, nest/unnest, reorder, retarget, delete; written to the file as page destinations (external URIs kept); one undo step per edit | ✅ |
| Links on pages work like in a reader: nothing is drawn over them, the cursor changes on hover, a click follows them (internal jump, external `http(s)` in a new tab), text under a link stays selectable, a focus frame appears only for keyboard navigation; Back/Forward jump history per document (outline, links, search hits, thumbnails), Alt+←/→ | ✅ |
| Pages: rotate, delete, reorder (drag & drop), duplicate, extract to new document, insert blank, reverse, merge; insert chosen pages of another file before/after the current page or at either end (one undo step for several files); copy or move pages to another open tab | ✅ |
| Undo/redo (operation log), multi-document tabs, download, password-protected files | ✅ |
| Rename a document from its tab (double-click or F2); the name is used for downloads and derived files and survives a reload | ✅ |
| Open from the clipboard: Ctrl+V anywhere or the “Open from clipboard” tool; PDF files, images (each becomes a page) and text with base64 (plain, data: URL, PEM armour, URL-safe) | ✅ |
| Tab session: open documents and their history survive a reload; closed tabs are purged | ✅ |
| Command palette (Ctrl+K), keyboard shortcuts, RU/EN, light/dark theme | ✅ |
| Server tools: OCR (ocrmypdf, optional), compress, repair, linearize, sanitize, protect/unlock, PDF→Word/images/text/Markdown, Office→PDF, images→PDF, PDF/A | ✅ |
| Annotations: highlight/underline/strike-out/squiggly over selected text, notes, text boxes (edited in place), rectangles, ellipses, lines, arrows, pen, stamps; colour/fill/width/font size/opacity; select, move, resize, delete; comments panel with authors, dates, marked text and threaded replies | ✅ |
| Forms: fill text/multiline/checkbox/radio/combo/list fields in place (read-only, required, max length respected), export/import values as JSON (one undo step), reset, flatten, create text/checkbox/drop-down fields | ✅ |
| Compare (in the browser): word diff across the whole document (reflow-safe), page alignment (inserted/removed pages), formatting changes (font/size/colour), text position changes, graphics changes (pixel diff of non-text areas); side-by-side and overlay/difference views, change list with filters and N/Shift+N navigation, HTML report | ✅ |
| Structure → on the page: hover or click anything drawn on a page (text runs, images, vector graphics, annotations, form fields, links) to highlight it and see its metadata — font, size, colour, baseline; pixels, effective dpi, colour space; link targets — with a jump to its PDF object; filters by kind, all-outlines view | ✅ |
| Structure inspector: fonts (type, embedding, subset, encoding, ToUnicode, warnings, download program), form fields (type, value, DA font/size/colour, flags, MaxLen, options, scripts, widgets → show on page), images, document properties (version, permissions, PDF/A, tags, layers, attachments, JavaScript, pages), raw object browser with stream preview/download | ✅ |
| Editing existing text: click a paragraph and type in place (same font, size, colour, line spacing, alignment); the embedded font is reused when it has every glyph, otherwise a similar standard font is used with a warning; add new text; change font/size/colour/alignment; find & replace across the document (one undo step); edited fonts are subset on download | ✅ |
| Digital signatures, in the browser (the key never leaves it): PAdES B-B / B-T (`ETSI.CAdES.detached`, signing-certificate-v2, RFC 3161 timestamp via a stateless server relay), RSA and ECDSA, modern and legacy `.p12/.pfx`, visible or invisible, incremental so earlier signatures stay valid; verification of all signatures (integrity, coverage, certificate, timestamp) | ✅ |
| Mark areas, text or search results (email, phones, cards, passport, SNILS, INN, IP presets) and review them before applying redaction. Redaction removes marked text, image pixels and vector art, with optional metadata removal. The exported copy excludes prior revisions and their digital signatures. A new signature covers the redacted file. | ✅ |
| Compare: pixel-by-pixel view (heat map, share of changed pixels, sensitivity) and a pixel mode that lists every visible difference | ✅ |
| Page tools in the browser: watermark (rotated, under or over content), page numbers, Bates numbering, headers/footers (placeholders {n}, {total}, {label}, {date}), split by ranges / every N pages / bookmarks (ZIP or tabs), crop margins, resize to a paper size, N-up, booklet, extract all images | ✅ |
| Whole-file tools in the browser: AES-256 protection with permissions, password removal, repair, sanitise (scripts, metadata, attachments, links, comments), image compression with a size report, PDF → PNG/JPEG, PDF → Markdown/text/HTML/JSON, images → PDF | ✅ |
| Privacy: browser-only mode, encrypted tab storage, memory-only option, erase all data, CSP and security headers | ✅ |
| Offline (PWA): a service worker precaches the app shell, the MuPDF WebAssembly engine and the OCR core, and caches the language models on first use; installable (manifest, icons); an in-app bar offers to reload when a new build is deployed; documents and `/api` are never cached | ✅ |
| Viewer: single page, two-page spread and book layouts, night mode, full-screen presentation (F5); sidebar tabs for attachments (add, download, remove) and layers (show/hide, saved as the default state) | ✅ |
| Move paragraphs and images by dragging them in edit mode (a paragraph is re-set at the new place, an image is re-drawn from the same object; both one undo step); insert images into pages (edit mode: drag a box or click); handwritten signature drawn on a pad, placed as an ink annotation or inside a visible digital signature (kept in memory only) | ✅ |
| XFDF export/import of comments and form field values (threads kept, one undo step) | ✅ |
| Compare → objects: in the side-by-side view, hover or click text, images and other objects on either page; a click finds the counterpart on the other side and the panel shows both objects' metadata with differing properties highlighted (font subset, size, colour, baseline, encoding…) | ✅ |
| Compare → file structure: properties, pages, fonts, form fields, annotations, bookmarks, attachments, layers | ✅ |
| Russian qualified signatures (GOST): verification of GOST R 34.10-2012 (256/512) and 34.10-2001 signatures with Streebog / 34.11-94 in the browser (pure JS, checked against the RFC 4491/9215 example certificates); signing with a GOST key file (.p12/.pfx) or through the CryptoPro CAdES browser plug-in (keys on tokens never leave CryptoPro; only the hash goes to the plug-in); detached/attached CMS signatures of any file (.sig, DER or base64) verified and created; certificate chain validation (RSA/ECDSA/GOST) against a per-device trust store of root and intermediate certificates (no CRL/OCSP: nothing is fetched); Russian DN attributes (ОГРН, ИНН, СНИЛС) shown | ✅ |
| Structure → Colour: ICC profiles (header, description, class, colour space/PCS, white point, primaries, tone curves, LUT/matrix, tags; download .icc), output intents, spot colours (Separation/DeviceN), device colour spaces in use | ✅ |
| Accessibility check (PDF/UA, Matterhorn basics): tags, alternative text, language, title, fonts, Unicode, tab order, scanned pages, field tooltips, link descriptions | ✅ |
| HTML / Markdown → PDF in the browser (MuPDF layout engine, no remote resources), PDF → PowerPoint in the browser, PDF → Excel tables on the server | ✅ |
| PDF → Word in the browser (`docx` library): blocks from MuPDF's structured text become paragraphs with runs (bold/italic/size/colour/serif-sans-mono), headings from font sizes (largest = H1), bullets, left/centre/right alignment from block position, inline images at page size, page size and margins from the PDF, page breaks; tables are not reconstructed (the LibreOffice server variant remains as “PDF → Word on the server”) | ✅ |
| Images: replace or delete an image from Structure → on the page (text and vector art stay); fonts: "Open in fontutil" hands an embedded TrueType/OpenType program to the configured Fontutil service in a new tab, together with the glyph → code point pairs from the font's ToUnicode map so that fontutil can rebuild the cmap that iText/OpenPDF (JasperReports) subsets lack (after confirmation; disabled in browser-only mode; set `VITE_FONTUTIL_URL` at build time to enable the action) | ✅ |
| OCR in the browser (tesseract.js, LSTM): Russian + English, the worker, WebAssembly core and gzipped tessdata_fast models are served by this site (the models ship with the repository and the worker and core come from npm packages), page rasters never leave the device; words become an invisible (fully transparent) text layer in a Cyrillic-capable base font, scaled to each word box on its baseline, so text is selectable, searchable and copyable; pages that already have text are skipped, skew is corrected first; per-page word counts and confidence; batch step; the ocrmypdf server variant remains as “Recognize text on the server” | ✅ |
| Remove blank pages in the browser: grey rendering, 6% margins ignored, isolated specks not counted, ink share against a strict/normal/loose threshold; pages with text or annotations are never removed; per-page report; batch step | ✅ |
| Straighten scans (deskew) in the browser: projection-profile skew detection (±10° by default, 0.05° resolution) on a grey rendering of each page, the page content is rotated about its centre by wrapping the content streams in a `cm` (page size, scan image, text layer and links untouched), per-page report with the detected angles, pages without text lines are left alone; also a batch step | ✅ |
| Facsimile: a per-device library of signature and seal images (from a scan, the signature pad or the clipboard; paper knocked out to transparency, trimmed), placed on a page with a click, moved and resized by hand, stamped as page content on one page, all pages or a list in one undo step; stored encrypted (non-extractable AES-GCM key in IndexedDB), never sent anywhere, erased with everything else | ✅ |
| Batch processing: several files through a chain of steps (stamps, crop, resize, N-up, sanitise, rotate, compress, OCR, PDF/A, protect), presets, ZIP or tabs | ✅ |

## Workspace tools

- Switch document tabs to return to the same zoom and scroll position. Open **Edit history** to restore an earlier step or move forward again. A new edit replaces the later steps.
- In the command palette (Ctrl+K), select a star to pin or unpin a tool. Only tool identifiers are saved in browser preferences.
- In **Snapshot**, drag a rectangle in either direction to copy a PNG or download it. In **Ruler**, drag to measure from the top-left origin in mm, cm, pt or CSS px (96 per inch). Click to place temporary horizontal or vertical guides. Press Escape to exit.
- **Compare text positions** is on by default. In the side-by-side view, teal outlines mark matching text in its old and new positions. The **Layout** filter shows shifts in PDF points and text that moved across pages. **Shift tolerance** defaults to one point per axis. Set the threshold for text in points or millimetres. For scans of matching page size, opt into **Align scans** to compensate for small overall offsets, rotation and scale in graphics, overlay and pixel comparisons. Leave this off when checking overall layout.
- Use **Paired cursor** and **Dual magnifier** to inspect the corresponding region on both pages at 3× magnification. **Movement arrows** indicate text shifts and recognised graphic moves.
- Select a coloured marker on the change map to jump to a difference. **Changed pages only** follows the active filters and retains unpaired pages. **Group similar changes** collects recurring shifts and formatting changes into expandable groups.
- Select a change to set its review status and add a comment. Reviews stay in memory until you reset, close a compared document or compare again. Export the HTML report or download a PDF with side-by-side page images, coloured highlights and a review log. Both exports include all detected changes regardless of display filters. Excluded areas remain visible in the PDF page images.
- **Compare with original** opens the current revision beside its original without a second document tab. In comparison setup, open **Exclude regions** and draw on the preview to ignore recurring areas on both sides. Relative rectangles apply to all pages, filtering word centers and pixel changes. Structural inspection still covers the entire file. Exclusions do not redact the documents.
- **Find duplicates** proposes visually similar pages from small renders. Check the copies before selecting them in the page grid. A full visual match can still have different hidden fields or metadata.
- **Size breakdown** counts encoded image, font, attachment and page content streams once each. Other bytes include dictionaries, cross-reference data and previous revisions. **Compress to size** tries progressively smaller profiles locally, preserving the source. The tool reports an unmet limit and offers the smallest copy if it saves bytes. Rewriting a signed file invalidates existing signatures.

## Layout

```
apps/web/          React + TypeScript + Vite
  src/engine/      mupdf.js in a Web Worker (Comlink); ops.ts = edit operations (the history log)
  src/viewer/      viewer, sidebar, page grid
  src/tools/       tool registry — drives the home grid, command palette, shortcuts
  src/server/      API client and the server-tool dialog (form generated from JSON Schema)
  src/store/       documents store; session.ts = tab-scoped persistence in IndexedDB
  src/compare/     diff.ts (patience+Myers word diff, page alignment), visual.ts (pixel diff), run.ts, UI
  src/inspect/     inspect.ts (fonts, fields, images, doc info, object browser), UI
  src/engine/annots.ts  annotations and form fields over mupdf.js (ops: addAnnot, updateAnnot, setField…)
  src/engine/textedit.ts  text editing: paragraphs, font planning, layout, redact + re-set (op: editText)
  src/edit/        in-place text editor, edit toolbar, find & replace
  src/sign/        pkcs12.ts (keys), prepare.ts (PDF placeholders, incremental save), cms.ts (CMS, TSA, verify), UI
                   gost.ts (GOST R 34.10/34.11 via gost-crypto, curves from RFC 7836), chain.ts (trust chains), trust.ts (trust store),
                   sig.ts (.sig files), cryptoPro.ts (CryptoPro plug-in), testkeys.ts (test certificates)
  src/engine/icc.ts  ICC profile reader and colour inventory
  src/redact/      redaction marks, pattern search, apply dialog
  src/engine/pageops.ts  stamps, images, imposition, resizing, layers, attachments (ops)
  src/engine/convert.ts  encryption, sanitising, image compression, PDF → images/text, images → PDF
  src/tools/dialogs/     browser-tool dialogs: fields described as data, form built automatically
  src/tools/batch/       batch processing: pipeline.ts runs one file through a chain of steps
  src/engine/xfdf.ts     XFDF import/export; a11y.ts accessibility check; pptx.ts PDF → PowerPoint
  src/compare/structure.ts, snapshot.ts  structure comparison
  src/annotate/    annotation tools layer, toolbar, comments panel
  src/forms/       live form inputs over the page, form toolbar, field creation
services/pdfutil/  FastAPI, stateless: POST /api/tools/{id} with files → result in the response
  tools/           server tools; each declares a pydantic params model published at GET /api/tools
tests/fixtures/    generated PDF corpus (make_fixtures.py)
deploy/            Dockerfiles, nginx config
```

## Development

[Как запустить фронтенд без бэкенда](LOCAL_UI.md) — пошаговая инструкция на русском.

The project uses OpenSpec. Each requirement links to its implementation, verification and Git history in the [traceability index](openspec/traceability.md). The [contributor guide](CONTRIBUTING.md) covers OpenCode, change proposals, commit trailers, CI and archiving.

### Frontend only

Use Node.js 24 and npm 11. From the repository root, run the following commands in one terminal.

```bash
npm ci
npm run dev
```

Open the `Local` URL printed by Vite, usually [http://localhost:5173](http://localhost:5173).
The repository includes the [Russian and English OCR models](apps/web/public/tessdata/).
Once npm dependencies are installed, both development and production builds work without
GitHub access. Run `npm run dev` for subsequent starts. To disable server tools, open the
shield menu and select **Browser only**.

### Optional API

For server tools, keep Vite running and open a second terminal at the repository root.
Use Python 3.12 or later. Some tools also need Tesseract (`tesseract-ocr-rus`),
Ghostscript, qpdf or LibreOffice (Writer/Calc/Impress).

```bash
python3 -m venv services/.venv
services/.venv/bin/python -m pip install -e 'services[dev]'
services/.venv/bin/uvicorn pdfutil.api:app --app-dir services --reload --port 8000
```

Vite forwards `/api` to port 8000. Check `/api/health` on the Vite URL and turn off **Browser only** to use server tools.

### Tests

The full Playwright suite and server tests require the Python environment above.

```bash
npm run lint
npm run build
npm test                       # Vitest with real MuPDF in Node
npm exec --workspace web -- playwright install chromium
npm run e2e                    # Playwright starts Vite and the API
npm run spec:check
services/.venv/bin/pytest services
services/.venv/bin/python tests/fixtures/make_fixtures.py   # regenerate fixtures
```

## Running the full stack

```bash
docker compose up --build       # http://localhost:8080 (PDFUTIL_PORT=… to change)
```

`web` (nginx + static build) → `api` (FastAPI). The API container has a read-only filesystem; uploads
exist only in a tmpfs scratch directory for the duration of one request. nginx streams uploads through
and never spools responses to disk. Scale by running more `api` replicas behind the proxy.

API: `GET /api/tools` (catalogue with JSON Schema params), `POST /api/tools/{id}` (multipart `files` +
JSON `params`). One result is returned as the response body; several are zipped and marked with
`X-PDFUtil-Bundle: 1`. Tool errors come back as `422 {"detail": "..."}`.

Server settings (environment, prefix `PDFUTIL_`): `SCRATCH_DIR`, `MAX_UPLOAD_MB`, `MAX_FILES_PER_REQUEST`,
`MAX_CONCURRENT` (tools running at once per process), `QUEUE_TIMEOUT` (seconds to wait for a slot → 503),
`TSA_URL` (RFC 3161 timestamp authority for signatures; default DigiCert), `TSA_TIMEOUT`.

## First visit and release notes

A first visit starts a short tour (`apps/web/src/ui/Tour.tsx`): seven steps that spotlight the drop zone,
the tool grid, the command palette and the privacy badge, skippable at any step (Esc). It is remembered
per browser and can be replayed from the home page or the command palette.

`apps/web/src/changelog.ts` holds the release notes shown in the "What's new" dialog. A browser that has
seen an earlier release gets the newer entries once on its next visit; a first visit only records the
current release. The notes can be reopened from the home page or the command palette. Add an entry (dated
`id`, newest first) whenever a deploy brings something users can see.

## Adding a tool

- **Browser tool:** add an entry to `apps/web/src/tools/registry.ts`. If it changes the document, add an
  `Op` to `src/engine/ops.ts` so it gets undo/redo for free. Settings go in `src/tools/dialogs/specs.ts`
  (a list of fields plus `run`); labels come from `ctool.*` keys in `src/i18n`.
- **Server tool:** add a function with `@tool(...)` in `services/pdfutil/tools/`, plus a registry entry
  with `run: server('<id>')` in the web app. The settings form is generated from the params model; labels
  come from `param.*` keys in `src/i18n`.

## Notes

- Server tools report upload/download progress; processing itself shows an indeterminate bar (no job
  state is kept on the server, so there is nothing to poll).
- A password-protected document asks for its password again after a reload: passwords are never stored.
- The MuPDF WebAssembly module is about 10 MB (4.8 MB gzipped). It is loaded once and cached.
- AGPL-3.0: if you run a modified version as a network service, you must offer its source to users.

### PDF/A validation

Open **Structure → PDF/A**, choose one of the eleven PDF/A profiles (default: 2b),
then run validation. The current saved representation is sent to this application's
server; untouched documents retain their original bytes. The UI groups failures by
standard rule, with translated categories and original veraPDF messages/context.
Results become stale after edits or a profile change. Reports are not persisted or
exported. Local-only mode disables this operation. Passing means passing automated
profile checks, not a manual assessment of semantic tagging quality.

The server image includes veraPDF 1.28.2 (pinned download and SHA-256) and Java.
For a native server install veraPDF and set `PDFUTIL_VERAPDF_PATH` if it is not on
PATH. `PDFUTIL_VALIDATION_TIMEOUT` defaults to 300 seconds; JVM heap is limited to
512 MiB per validation process. Existing upload and concurrency limits also apply.
The API tool `validatePdfa` accepts one PDF and `{ "profile": "2b" }`, returning a
versioned JSON report. Technical failures return `status: "incomplete"`, never a
compliance verdict. The UI shows at most 100 instances per failed rule, while totals
cover the complete validation. Temporary uploads and reports are deleted after the
response. No automatic PDF repair or PDF/UA validation is performed.

Run integration tests with an installed validator:
`PDFUTIL_VERAPDF_PATH=/path/to/verapdf pytest services/tests/test_validate.py`.
