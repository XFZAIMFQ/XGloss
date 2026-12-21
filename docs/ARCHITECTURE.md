# Project Architecture

```text
src/
  domain/             Vocabulary, tokenization, collections, statistics, and runtime contracts
  data/               Extension-origin IndexedDB and restricted settings storage
  services/           OpenAI-compatible translation and background handler
  platform/           Typed extension runtime messaging
  features/
    web/              Web page chunked scanning and viewport highlighting
    pdf/              PDF.js page-level rendering and extraction lifecycle
  components/         Shared WordCard, ReadingPanel, ShadcnSelect, and workspace components
  i18n/               Typed UI copy and error message catalog
  assets/             Shared UI stylesheets (including ui.css injected into web Shadow DOM)
  entrypoints/        Background worker, content script, popup, options, library, and PDF reader
scripts/              Asset preparation scripts (PDF.js runtime)
tests/                Domain, storage, translation protocol, and browser smoke verification
public/               Bundled icons and third-party licenses
```

## Data Flow

Both the web content script and the PDF reader extract tokens from raw text and compute word frequencies and reading coverage against the same vocabulary state. Encounter locations retain source metadata, and vocabulary states are shared globally by normalized term key.

All persistent mutations pass through the background handler (`src/services/background-handler.ts`). Extension-origin IndexedDB transactions (schema v4 with separate PDF history and file handle stores) atomically update `words`, `encounters`, and `activities`. UI surfaces update after receiving confirmed responses, and background broadcasts (`vocabularyChanged`, `siteReadingChanged`, `spotlightChanged`, `candidateRecallChanged`, `selectionTriggerChanged`, `translationLanguagesChanged`, `activeCollectionChanged`) keep open PDF pages, web tabs, and extension pages synchronized.

Vocabulary supports `learning` grades `1-4` (legacy ungraded records read as level `1`), `known`, and `ignored`. Reading coverage is computed from `known` token occurrences divided by non-ignored valid tokens. Words can be organized into multi-language `VocabularyCollection` records across 8 languages (`en`, `ja`, `ko`, `de`, `fr`, `es`, `ru`, `it`). Newly rated words default to the stored `activeCollectionId` (falling back to the top sorted collection), while re-rating an existing word preserves its current collection unless explicitly reassigned.

The background handler serves vocabulary state and non-credential reading preferences (`selectionTrigger`, `translationLanguages`, `spotlight`, `recallCandidateMeanings`) to content scripts. Privileged operations (`setSelectionTrigger`, `setTranslationLanguages`, `activeCollection`, `setActiveCollection`, collection/word management including collection deletion & batch word deletion, sanitized wordbook profile summaries & manual collection sync, export/import, statistics) require extension pages (`extensionOnly`), while API credentials, multi-provider translation profiles, external wordbook tokens, Google Drive OAuth sync credentials, and card display settings are strictly restricted to `options.html` (`optionsOnly`). Persistent storage uses `chrome.storage.local` configured at `TRUSTED_CONTEXTS` access level so secrets never leave restricted extension storage.

The Library workspace loads paginated meanings and recent encounters, lets users manage collections (create, edit, pin, delete with move-or-delete choice, optional external wordbook binding & manual append sync), sort and filter words, bulk-select and delete words via right-side checkboxes, and renders a local-date activity heatmap tracking `added`, `rated`, and `reviewed` events. JSON v2 backups export collections, words, saved meanings, encounters, and activities while maintaining backwards compatibility with JSON v1 and CSV (`word,state,level,meaning` and WordByWord) imports. Optional Google Drive `appDataFolder` sync uses `chrome.identity.launchWebAuthFlow()` to merge and upload JSON v2 backups privately in the user's own Drive app data folder, while backing up only the non-secret OAuth `clientId` via `chrome.storage.sync` (keeping access tokens strictly local in `TRUSTED_CONTEXTS` storage). PDF bookmarks and last-read pages are persisted locally by document fingerprint.

## English vocabulary and shortcuts

`domain/lemmatization.ts` resolves dictionary forms with the packaged wink-lexicon POS list, irregular verbs and conservative exceptions. The active source language gates collection and reading. Automatic source detection falls back to the active collection. The word card respects a per-card override. Scanning never requests a translation for morphology. Grouped unknowns retain a representative surface form so the source adapters can locate the correct text. Explicit entries win over derived matches.

The stored key preserves selected case distinctions including US versus us. Legacy lowercase keys remain valid for backup import. The optional encounter field `original` participates in the encounter ID for changed selections. Other glosses retained by a merge live in `otherMeanings`. These are additive fields using the existing stores and indexes. No automatic rewrite occurs on startup. The English collection preview proposes at most 200 changes with unique destinations. The worker validates the preview against current records and preferences before committing words, encounters and activity links in one transaction.

Chrome selection actions dispatch to an enabled top-frame reader. The PDF reader provides its own text-layer menu. Both use the same selection actions. Quick add checks existing ratings in the write transaction. A bounded worker map delays external sync for new quick additions to allow undo. The worker checks the original addition ID, timestamp, state and encounter before removing it. Subsequent changes prevent undo. External sync remains best-effort on worker shutdown.

## Translation Protocol

`Base URL` specifies the API root, such as `https://example.com/v1`. Requests are sent via `POST {baseUrl}/chat/completions` with `model`, `messages`, and `stream: false`. Authorization uses a Bearer header (optional API key so unauthenticated local `http://localhost` services work without credentials). The Options page provides a DeepSeek preset configured with the official endpoint and `deepseek-flash`; DeepSeek JSON output and non-thinking parameters are only attached to the official DeepSeek origin.

When a `WordCard` opens (or when switching language direction via its per-card bottom-right switcher), translation runs with the selection and optional sentence context:

- Words and phrases receive up to 5 context-ranked candidate glosses (`kind: "meanings"`), saving the chosen gloss per encounter without mutating global language defaults on per-card overrides.
- Clauses, sentences, and passages receive a full text translation (`kind: "text"`).
- Responses are validated with Zod schemas and rendered strictly as plain text. `Simple` and `Detailed` definition modes share the same cached response, with `Detailed` additionally showing part of speech, phonetics, and source context when available.

The Popup's active-collection selector unidirectionally updates the global default `sourceLanguage` to match the selected collection's language, while allowing independent overrides of `sourceLanguage` and `targetLanguage` in global preferences. `ReadingPanel` shares `translateSelection` with `WordCard`, displaying only the top context-ranked gloss for visible rows in expanded panels (up to 5 concurrent lookups per panel; in Recall Mode, lookups defer until revealed).

The background cache computes a `version: 5` SHA-256 key from provider configuration, the form-hint setting, effective `sourceLanguage` / `targetLanguage`, normalized selection text, and sentence context. Requests use `temperature: 0.1` and explicit target-language constraints to prevent source-phrase echoing. Concurrent requests sharing the same cache key coalesce onto a single upstream request, aborting upstream only when all waiting consumers cancel. Requests enforce per-call timeouts, a global cap of 6 concurrent upstream translations, and tolerate cache write failures without failing the returned translation. Origin permissions for both remote HTTPS providers and local HTTP servers are explicitly requested on user action.

## UI Copy & Shared Shadow DOM Styles

All visible labels, accessibility strings, and extension error messages are typed and centralized in `src/i18n/zh-CN.ts`, checked at compile time by `t()`. UI copy and online translations enforce ASCII half-width punctuation, while captured source selections and encounters preserve original source punctuation.

`WebReader` mounts inside an open Shadow DOM (`#xgloss-root`) injected with `src/assets/ui.css?inline` only. Shared controls rendered both in webpages and extension pages (`WordCard`, `ReadingPanel`, `SelectionTriggerIcon`, `ShadcnSelect`, `LanguageFlag`, `BrandLogo`) keep their styles in `src/assets/ui.css` rather than component `<style scoped>` blocks so styling stays consistent inside webpage Shadow Roots.

## Web & PDF Lifecycle

Accessible HTTP(S) pages run lightweight content-script listeners and read per-hostname `siteReading` preferences before mounting analysis. When disabled for a hostname, the active panel, word card, trigger icon, observers, and highlights tear down immediately while retaining the lightweight restoration listener. Spotlight highlighting, Recall Mode, `selectionTrigger` (`'auto' | 'icon' | 'off'`), and `webAnalysisScope` (`'main' | 'full'`) are extension-wide local preferences applied across open web tabs and PDFs (`'main'` targets `main, article, [role="main"]` while excluding `nav/header/footer`; `'full'` scans `document.body` including sidebars and headers while still excluding scripts, inputs, and code blocks). Clicking candidates inside `ReadingPanel` always opens `WordCard` regardless of `selectionTrigger`.

Web scanning partitions initial discovery and incremental DOM mutations by time and node budgets, retaining compact chunk summaries and capping active CSS Highlights at `5,000` ranges near the viewport. Removed nodes drop cached references cleanly via `MutationObserver` and recover from budget limits as content shrinks. A debounced document-level root observer plus `popstate`/`hashchange`/`tabs.onUpdated` navigation signals automatically restart `PageAnalyzer` when SPA route transitions replace `<main>`/`<article>` elements or change the active pathname.

PDF.js parses documents in a dedicated worker and manages single/two-page and continuous/paginated layouts with visible-page rendering queues. The main canvas budget is 8,388,608 pixels (32 MiB of RGBA data). Larger pages can use PDF.js detail canvases. Nearby rendered text layers share a 5,000-range highlight budget. Background page statistics scan incrementally and preserve last-read progress and bookmarks per PDF fingerprint. Large files remain subject to per-page vector/text complexity, decoding time, and overall file size.

The WXT public-assets hook builds the PDF worker from the pinned pdfjs-dist source. `scripts/pdf-text-worker.ts` uses PDF.js's separate whitespace path for horizontal Latin text in the viewer's marked, unnormalized text stream. It bounds extra word breaks at 2,000 per extraction call. The reader uses the resulting text nodes for native selection, copying and Spotlight. Plain `getTextContent()` for vocabulary analysis is unchanged. When upgrading PDF.js, review the worker anchor, TextLayerBuilder stream flags and CSS transforms together and rerun the browser fixture with explicit PDF word spacing.

## Preferences, recent PDFs and portable backups

The worker owns settings and IndexedDB. Extension pages and the injected shadow host read appearance preferences via typed runtime messages. Each context follows its own system color scheme when requested. The reader can override the global theme. Chrome uses native `_locales` catalogs for the extension description.

The PDF library records up to 50 documents by fingerprint. File handles travel through a reader-only service worker MessageChannel using structured cloning. The worker keeps handles out of normal JSON responses. Clearing recent documents deletes associated handles and preserves reading progress and bookmarks.

Only Options can request or restore workspace snapshots. Portable backups use a ZIP of bounded JSON entries, optionally enclosed in an XG01 envelope with a 16-byte salt, 12-byte IV and AES-256-GCM payload. PBKDF2-SHA256 uses 600,000 iterations. Secrets require encryption. The worker validates the snapshot, excludes concurrent requests during restore and uses a single IndexedDB transaction for document and vocabulary stores. It attempts to restore previous settings if a write fails. Chrome storage and IndexedDB do not share a transaction, so interruption between writes may require the safety backup.

## Current Scope

This implementation covers web pages, text-layer PDFs, multi-language local vocabulary management (sorting, bulk deletion, collection deletion with move/delete options), 3-mode selection triggering, configurable web analysis scope (`main` / `full`) with automatic SPA re-analysis, multi-profile OpenAI-compatible translation with per-card overrides, optional Google Drive `appDataFolder` cloud sync, extensible external wordbook adapters (Eudic and MaiMemo with persistent dual sliding-window rate limiting, debounced auto-sync coalescing, manual append sync, and opt-in auto-sync), review sessions, and activity statistics. Scanned PDF OCR and additional UI locales remain open for future extension.
