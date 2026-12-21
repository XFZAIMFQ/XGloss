# Implementation Status & Verification Log

## 2026-12-20 English word forms and context menus

- Node 24.13.0 passed typecheck, lint, 138 unit tests and the production build. Cases include inflections, protected names, ambiguous nouns and verbs, invalid model hints, grouping and exact matches, case-sensitive backups, duplicate additions, undo guards, merge rollback, retained meanings and activity references.
- The isolated Chromium smoke suite passed with a 2,000-paragraph article and a 300-page PDF. The suite observed 344 web highlight ranges at its sampling point. It exercised the English form switch, the word card's original-form override, quick add with automatic selection disabled, undo, repeat add on a known word, the PDF text-layer menu and an English collection cleanup with a JSON download.
- The web test sent the same tab message as the extension menu. The PDF test dispatched a contextmenu event and clicked the rendered command. Native Chrome menu interaction, real model judgement, external wordbook accounts and Drive round trips were not tested. No corpus accuracy, latency or sustained memory claim follows from these fixtures.

## 2026-12-16 Workspace backups, appearance and recent PDFs

- Verified typecheck, lint, 56 unit tests, production build and the Chromium smoke suite with the 300-page fixture. Browser coverage includes changing the interface language and theme across tabs, importing a portable ZIP backup in merge mode, denying snapshot access from Library, pinning and clearing PDF history while retaining progress, and reopening a file handle after reload.
- Separate isolated Chromium profiles exported and restored an encrypted backup containing a synthetic provider key, word, progress, bookmark and display preferences. An incorrect password failed. Canceling replacement retained the target data. Confirming it restored the sample after the encrypted safety download.
- Tested the 1,347-page RP2350 manual with a file handle from Chromium's private file system in place of the OS picker. Reopening restored viewer page 124 in single-page mode. Verified English, Simplified Chinese, Traditional Chinese and emulated system light/dark changes. Native file permission prompts after a browser restart, large backups near the 50 MB limit, crash recovery and a full native-language review remain unverified.

## 2026-12-15 PDF word selection and Spotlight

- Reproduced on the 1,347-page RP2350 Datasheet, viewer page 124 (printed 123). The line containing “interrupt handler” used 1.55486 pt of extra word spacing. The previous text layer fit one substitute-font run to the line width. Its internal word boundaries drifted despite matching page bounds. The viewer now keeps word starts from the PDF text matrix. Selection context walks up to 128 nodes in each direction from the selected occurrence. Verified a repeated “processor” near the end of the page retained the Technical Reference Manual sentence.
- In isolated headless Chromium at 2560 × 1280 CSS pixels, 200% zoom and DPR 1.5, derived drag coordinates from PDF text advances and word spacing independently of DOM ranges. Checked 15 words on that line, three heading words and two phrases. Exact mouse selections and plain text from synthetic copy events improved from 14/20 to 20/20. Maximum horizontal Spotlight boundary difference for the seven words from “interrupt” through “access” fell from about 6.75 to 0.15 CSS px, measured against PDF advances scaled to the displayed page. These are advance positions, not the edges of painted ink. The same 20 samples passed at zoom/DPR pairs 100%/1, 150%/1.25 and 200%/2.
- At 200% and DPR 1.5 this page now uses a 2379 × 3366 main canvas at 1586 × 2244 CSS pixels. The previous main buffer was 1188 × 1680 with a separate detail canvas. The larger canvas budget avoids resampling that detail canvas on this configuration. Larger displays can still trigger detail rendering.
- Remaining checks include complex scripts, ligatures, unusually dense content beyond the split budget, partial-word selection within a run and long-session memory use. Native double-click treats the hyphen in “pre-empting” as a word separator. Dragging the full compound copied it intact.

## 2026-12-15 PDF reader and Spotlight alignment

- The reader opens in dark mode with one toolbar, collapsible outline, page previews and bookmarks. At startup, widths of at least 1,200 CSS pixels use two pages and widths below 800 start with the sidebar closed. The theme switch applies to the current reader instance.
- PDF.js pages use content-box sizing. The viewer resets to `lang="und"` when opening a document so untagged text does not inherit the Chinese UI locale. PDF.js can then apply the document language. The thumbnail list renders one page at a time with up to 24 canvases of at most 180 × 254 pixels. Leaving the window cancels work and clears buffers.
- Compared the previous and updated builds in isolated headless Chromium using the 1,347-page RP2350 Datasheet, page 2 at 100% zoom, 2560 × 1280 CSS pixels and device scale factor 1.5. Both used a 1188 × 1683 bitmap. The old canvas displayed at 774 × 1104 CSS pixels against a 792 × 1122 text layer. Both now measure 792 × 1122. In the line beginning “RPL reserves”, the last word's highlight center differed from the dark glyph center by about 90 device pixels before and 2 after (horizontal bounding-box midpoints, red channel below 142 for ink). Individual word boxes can still differ by several pixels.
- At 1600 × 1024, checked page 2 with device scale factors 1, 1.25, 1.5 and 2. Canvas and text layer bounds matched in all 20 cases (two-page fit, 100%, 125%, single-page fit and single-page fit rotated 90°). Also checked outline navigation and thumbnail jumps to the last page. This does not establish glyph accuracy on every page, parity with native Chrome, or sustained memory use during long scrolling sessions.
- Passed typecheck, lint, 50 unit tests, production build and the Chromium smoke suite including the 300-page PDF fixture.

## 2026-11-20 CI/Release, Multi-Profile Providers, Library Management, Google Drive Sync & External Wordbooks

- Added GitHub Actions workflow (`.github/workflows/release.yml`) triggered only on tag pushes (`*`) or manual `workflow_dispatch` to run checks, package `.output/*.zip`, upload artifacts, and publish GitHub Releases on tags.
- Added collection deletion (`deleteCollection`) with explicit user choice to either migrate existing words to another chosen collection or permanently delete the collection along with its words, encounters, and activities (preserving at least one collection and falling back `activeCollectionId` cleanly).
- Added word list sorting (`updated-desc`, `updated-asc`, `alpha-asc`, `alpha-desc`, `level-asc`, `level-desc`) right next to the state filter in Library, plus right-side row/page checkboxes and atomic batch deletion (`deleteWords`).
- Upgraded Translation Settings (`options.html`) to multi-profile OpenAI-compatible provider cards (`translationProviders`) with one-click switching, per-provider testing, deletion, and automatic migration from legacy single-provider settings.
- Added free Google Drive `appDataFolder` cloud sync (`src/services/google-drive-sync.ts`) using `browser.identity.launchWebAuthFlow()`, user-configurable OAuth Client ID, copyable Redirect URI, CSRF state validation, remote merge via `importVocabulary`, and JSON v2 upload.
- Added multi-profile external wordbook accounts (`src/services/wordbook-sync.ts`) supporting both **Eudic (欧路词典)** and **MaiMemo (墨墨背单词)** with per-collection binding in Library, opt-in auto-sync (default OFF), mastered-word keep/remove choice, explicit post-binding confirmation before syncing existing learning words, and manual append-only sync.
- Verified with `npm run typecheck`, `npm run lint`, `npm test` (42/42 passing across domain, repository, translation, Google Drive sync, and Eudic/MaiMemo adapters), `npm run build` (`6.48 MB`), `npm run zip` (`3.06 MB`), and Playwright Chromium smoke tests (`tests/browser-smoke.mjs`) verifying multi-provider CRUD/switching, sorting, right-side checkboxes + bulk delete, collection delete, `optionsOnly` secret isolation, and UI screenshots.

## 2026-11-19 Shadcn UI Redesign, Trigger Modes & Multi-Language Controls

- Removed the bundled offline ECDICT dictionary (`public/dictionary/`, `scripts/prepare-dictionary.mjs`, `src/services/dictionary.ts`) to reduce bundle size and rely on contextual online translation + saved word meanings; tightened the translation prompt with `temperature: 0.1`, explicit anti-source-echo rules, and cache `version: 4`.

- Redesigned extension pages (`library.html`, `options.html`, `popup.html`, `reader.html`) around a unified shadcn/ui Zinc aesthetic with a dedicated navigation shell, brand prism SVG logo ([logo.svg](../public/icon/logo.svg)), and bundled icons/fonts.
- Upgraded IndexedDB to schema v3 with `VocabularyCollection` management across 8 languages (`EN`, `JA`, `KO`, `DE`, `FR`, `ES`, `RU`, `IT`), collection pinning, inline word editing/deletion modals, and a 1-year GitHub-style daily learning activity heatmap.
- Replaced native `<select>` controls in Library filters, Review filters (fixing the filter label vertical misalignment), Settings (Default Definition Mode), Popup, and `WordCard` with unified `ShadcnSelect` and `LanguageFlag` components whose shared styles live in `ui.css` so they work inside webpage Shadow DOM (`#xgloss-root`).
- Added a 3-mode global selection trigger (`auto`, `icon`, `off`) in Popup (`SelectionTriggerIcon.vue` renders a compact `26x26` trigger icon near selections in `icon` mode without sending translation requests until clicked; `off` ignores text selection while leaving `ReadingPanel` word clicks active).
- Added Popup Active Collection (routing newly rated words with unidirectional `sourceLanguage` sync) and Translation Direction (`source -> target`) controls, plus a bottom-right per-card temporary language switcher capsule and upward popover on `WordCard` (layered `Escape` dismissal, `version: 3` translation cache key).
- Verified with `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (31/31 unit tests passing across domain, repository v3 migration, and OpenAI translation v3 cache/prompt tests), `npm run build`, and Playwright Chromium smoke tests (`tests/browser-smoke.mjs`) covering Popup controls, 3 trigger modes, webpage Shadow DOM card dropdowns, 2,000-paragraph web pages, and 300-page PDF workflows.

## 2026-11-18 Meaning Selection & Panel Previews

- Pre-selected the first context-ranked meaning in `WordCard` and persisted the user's chosen gloss per encounter while preserving word-level fallback meanings; kept JSON and CSV backwards compatibility for entries without stored meanings.
- Shared the IndexedDB translation cache between `WordCard` and `ReadingPanel`; panel candidate rows fetch only top context meanings for visible rows (up to 5 concurrent requests per panel) or lazily on reveal in Recall Mode.
- Verified in isolated Chromium against a local mock service: default selection persistence across reopens, shared context cache reuse (1 request across panel + card and deduplicated concurrent requests), inline recommended sparkles badge, and 5-way parallel panel fetches.

## 2026-11-18 Contextual Word Lookup & Passage Translation

- Added the DeepSeek preset to Options. Web and PDF `WordCard` load context-ranked glosses for words/phrases and full text translations for sentences/passages, sharing one response across `Simple` and `Detailed` modes and falling back to ECDICT offline definitions on failure.
- Consolidated UI copy and error strings into `zh-CN` using half-width ASCII punctuation across UI messages, local glosses, and normalized translations.
- Validated against live DeepSeek API (`register` in hardware context returning 4 ranked meanings and full-sentence hardware interrupt translation) and isolated Chromium smoke tests covering web/PDF selections, dictionary fallback, mode toggle, and cache reuse.

## 2026-11-18 Per-Site Web Analysis & Recall Mode

- Enabled declarative content-script auto-analysis for permitted HTTP(S) websites with per-hostname toggles stored locally and live teardown/restoration on open tabs.
- Synced Spotlight highlighting and Recall Mode preferences globally across multiple web origins (including non-secure HTTP origins) and the PDF reader.
- Verified in Chromium across two distinct hostnames: auto-attach, site disable teardown, persistence across reload, cross-tab Spotlight synchronization, and Recall Mode per-row reveal and reset.

## 2026-11-18 Floating Reader Polish

- Compacted the resting Reading Panel badge to a coverage pill expanding on hover/focus, moved header controls (`Spotlight`, collapse) inline, kept rated batch positions until manual refresh, capped visible card glosses in `Simple` mode with expandable overflow, and anchored toolbar actions cleanly.
- Verified in Chromium across keyboard expansion, viewport bottom flip (`#edge-word` under HTTP 503), `390px` mobile width, two-page spread PDF right-page selection, and screenshot comparisons. (Raspberry Pi docs returned HTTP 403 inside the isolated sandbox, so `#edge-word` local fixture was added.)

## 2026-11-18 Learning Grades, Activity Calendar & Multi-Page PDF Layouts

- Introduced 4-level learning grades shared between web and PDF, paginated collection browsing with inline rating adjustments, JSON v2 exports with encounter and activity histories, local-date activity statistics calendars, card default mode settings, and PDF.js Viewer single/two-page layouts, outline navigation, bookmarks, and per-document progress restore.
- Verified in isolated Chromium against a 2,000-paragraph page (344 sampled viewport highlight ranges after scroll) and a 300-page synthetic PDF (page-2 source capture in two-page spread, scrolling, outline jumps, bookmarks, rotated text-layer alignment, and reload progress restoration).
- Tested a real 14-page document ([Mozilla PDF.js public paper sample](https://mozilla.github.io/pdf.js/web/compressed.tracemonkey-pldi-09.pdf)) in headless Chromium (`1440x1000`): first text layer visible in ~1.00s after local file upload, jump to page 10 in ~0.44s, and 10 canvases observed after two-page toggle and scrolling (single-run automated timings including browser overhead; larger complex manuals, scroll frame timings, memory trends, and side-by-side comparisons against native Chrome remain unmeasured).

## 2026-11-17 Initial Runnable Release (`0.1.0`)

- Scaffolded strict TypeScript + WXT + Vue 3 extension with npm lockfile, coding standards, local ECDICT dictionary sharded into 44,688 entries, local & online PDF.js reader, chunked web highlighter, JSON/CSV import/export, OpenAI-compatible translation adapter, and Playwright Chromium smoke harness producing `.output/xgloss-0.1.0-chrome.zip`.

## Remaining Roadmap & Open Items

- **PDF Virtualization & Range Requests**: Add page-level virtualization and HTTP Range streaming for very large online PDFs beyond eager full download.
- **Morphology & Multi-Span Word Joining**: Extend tokenization beyond lowercase + apostrophe normalization to full lemmatization, multi-word phrase spotting, and hyphenated/split PDF `TextItem` word joining.
- **Complex DOM Environments**: Expand coverage beyond `main` / `article` / `role="main"` into cross-origin iframes, nested closed Shadow DOMs, virtualized scrollers, and full SPA root replacements (web & PDF both enforce 1,000,000-character analysis budgets).
- **OCR & External Sync**: Add OCR support for scanned PDFs, PDF internal annotations/links, and optional cloud/mobile companion sync (e.g., Eudic).
- **Real-World Performance Profiling**: Collect frame-time traces, heap snapshots, and comparative benchmarks on large real-world engineering manuals and long dynamic pages.
