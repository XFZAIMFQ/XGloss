<script setup lang="ts">
import { t } from '../../i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { browser } from 'wxt/browser'
import { PdfSession, type PdfOutlineEntry } from '../../features/pdf/pdf-session'
import { useMenu } from '../../features/reading/use-menu'
import { selectionActions } from '../../domain/menu'
import { appearance, darkSystem, readingForms } from '../../platform/appearance'
import { receiveDocument } from '../../features/pdf/launch'
import { pickPdf, selectPdf, fileLink, type LocalPdf } from '../../features/pdf/file-access'
import { tokenize } from '../../domain/vocabulary'
import { useReadingWords } from '../../features/reading/word-forms'
import { selectionAnchor } from '../../features/reading/selection-anchor'
import { pdfSelectionContext } from '../../features/reading/selection-context'
import { useSpotlight } from '../../features/reading/use-spotlight'
import {
    errorMessage,
    type PdfBookmark,
    type ReadingProgress,
    type SelectionTrigger,
    type Word,
    type WordSource,
} from '../../domain/models'
import { onReadingChanged, onVocabularyChanged, request } from '../../platform/messages'
import ReadingPanel from '../../components/ReadingPanel.vue'
import FloatingWordCard from '../../components/FloatingWordCard.vue'
import SelectionTriggerIcon from '../../components/SelectionTriggerIcon.vue'
import { Bookmark, FolderOpen, LayoutGrid, ListTree, X } from '@lucide/vue'
import ReaderToolbar from './ReaderToolbar.vue'
import PdfOutline from './PdfOutline.vue'
import PdfThumbnails from './PdfThumbnails.vue'

const container = ref<HTMLDivElement>()
const pages = ref<HTMLDivElement>()
const page = ref(1)
const fileInput = ref<HTMLInputElement>()
const light = computed({
    get() {
        const p = appearance.value
        const theme = p.readerTheme === 'auto' ? p.theme : p.readerTheme
        return theme === 'auto' ? !darkSystem.value : theme === 'light'
    },
    set(value: boolean) {
        void request('savePreferences', { readerTheme: value ? 'light' : 'dark' }).catch((reason) => {
            error.value = errorMessage(reason)
        })
    },
})
const zoom = ref(1)
const rotation = ref(0)
const pageCount = ref(0)
const scale = ref('page-fit')
const defaultSpread = () =>
    appearance.value.layout === 'auto' ? window.innerWidth >= 1200 : appearance.value.layout === 'double'
const spread = ref(defaultSpread())
const continuous = ref(true)
const title = ref(t('common.pdf'))
const documentId = ref('')
const sourceUrl = ref('')
const url = ref(new URLSearchParams(location.search).get('url') ?? '')
const status = ref(t('pdf.initialStatus'))
const error = ref('')
const loading = ref(false)
const ready = ref(false)
const narrowScreen = window.matchMedia('(max-width: 799px)')
const sidebarOpen = ref(!narrowScreen.matches)
const sidebar = ref<'outline' | 'bookmarks' | 'preview'>('outline')
const tabs = [
    {
        id: 'outline',
        icon: ListTree,
        get title() {
            return t('pdf.outline')
        },
    },
    {
        id: 'preview',
        icon: LayoutGrid,
        get title() {
            return t('pdf.preview')
        },
    },
    {
        id: 'bookmarks',
        icon: Bookmark,
        get title() {
            return t('pdf.bookmarks')
        },
    },
] as const
const outline = ref<PdfOutlineEntry[]>()
const outlineLoading = ref(false)
const outlineError = ref('')
const bookmarks = ref<PdfBookmark[]>([])
const bookmarkSaving = ref(false)
const bookmarked = computed(() => bookmarks.value.some((bookmark) => bookmark.page === page.value))
const selected = ref('')
const anchor = shallowRef<HTMLElement | Range>()
const anchorBoundary = computed(() => (anchor.value instanceof Range ? container.value : undefined))
const selectionTrigger = ref<SelectionTrigger>('auto')
const pendingSelection = shallowRef<{
    text: string
    anchor: Range
    page: number
    fallback: string
}>()
const selectedSource = ref<WordSource>({ title: '', url: '', context: '' })
const words = shallowRef<Word[]>()
const selectedRating = useReadingWords(words, selected, () =>
    session?.highlight(words.value ?? [], highlighting.value, readingForms.value),
)
const counts = shallowRef(new Map<string, number>())
const panelVisible = ref(false)
let session: PdfSession | undefined
let unsubscribe: (() => void) | undefined
let unsubscribeReading: (() => void) | undefined
let opening = 0
let selecting = 0
let refreshing = 0
let networkController: AbortController | undefined
let progressTimer: ReturnType<typeof setTimeout> | undefined
let pendingProgress: ReadingProgress | undefined
const { highlighting, setSpotlight } = useSpotlight((enabled) => {
    session?.highlight(words.value ?? [], enabled, readingForms.value)
})

async function reloadWords(): Promise<Word[]> {
    const generation = ++refreshing
    const result = await request('words')
    if (generation === refreshing) {
        words.value = result
        session?.highlight(result, highlighting.value, readingForms.value)
    }
    return result
}
async function refresh() {
    try {
        await reloadWords()
    } catch (reason) {
        error.value = errorMessage(reason)
    }
}

function flushProgress() {
    clearTimeout(progressTimer)
    const progress = pendingProgress
    pendingProgress = undefined
    if (!progress) return
    void request('setProgress', progress).catch((reason: unknown) => {
        if (progress.id === documentId.value) error.value = errorMessage(reason)
    })
}

function pageChanged(next: number) {
    page.value = next
    if (!ready.value || !documentId.value) return
    pendingProgress = { id: documentId.value, page: next, updatedAt: Date.now() }
    clearTimeout(progressTimer)
    progressTimer = setTimeout(flushProgress, 150)
}

async function open(data: Uint8Array, name: string, source: string, handle?: LocalPdf) {
    coverController?.abort()
    pendingFile.value = undefined
    const reader = session
    if (!reader) return
    const current = ++opening
    flushProgress()
    ready.value = false
    loading.value = true
    error.value = ''
    closeWordCard()
    counts.value = new Map()
    pageCount.value = 0
    rotation.value = 0
    panelVisible.value = false
    outline.value = undefined
    outlineLoading.value = false
    outlineError.value = ''
    bookmarks.value = []
    bookmarkSaving.value = false
    status.value = t('pdf.preparing')
    try {
        const document = await reader.open(data)
        if (current !== opening) return
        const id = `pdf:${document.fingerprints[0]}`
        title.value = name
        sourceUrl.value = source
        documentId.value = id
        const [progress, saved, history] = await Promise.allSettled([
            request('getProgress', id),
            request('bookmarks', id),
            appearance.value.remember ? request('pdfHistory') : Promise.resolve([]),
        ])
        if (current !== opening) return
        if (progress.status === 'rejected') error.value = errorMessage(progress.reason)
        if (saved.status === 'rejected') error.value = errorMessage(saved.reason)
        else bookmarks.value = saved.value
        const previous =
            appearance.value.resume && history.status === 'fulfilled'
                ? history.value.find((row) => row.id === id)?.view
                : undefined
        if (previous) {
            spread.value = previous.spread
            continuous.value = previous.continuous
            sidebarOpen.value = previous.sidebarOpen && !narrowScreen.matches
            scale.value = previous.scale
        } else if (documentId.value && opening > 1) {
            spread.value = defaultSpread()
            continuous.value = true
            scale.value = 'page-fit'
        }
        const restored =
            appearance.value.resume && progress.status === 'fulfilled' ? (progress.value?.page ?? 1) : 1
        pageCount.value = document.numPages
        pageChanged(Math.min(restored, document.numPages))
        await nextTick()
        if (current !== opening) return
        await reader.show(page.value, scale.value, { spread: spread.value, continuous: continuous.value })
        if (current !== opening) return
        ready.value = true
        historyReplace(id)
        if (appearance.value.remember) void remember(reader, id, name, source, document.numPages, handle)
        pageChanged(page.value)
        reader.highlight(words.value ?? [], highlighting.value, readingForms.value)
        void reader
            .analyze((nextCounts, analyzed, limited) => {
                if (current !== opening) return
                counts.value = nextCounts
                status.value = limited
                    ? t('pdf.budget', { pages: analyzed })
                    : analyzed < pageCount.value
                      ? t('pdf.analyzing', { current: analyzed, total: pageCount.value })
                      : ''
                if (!nextCounts.size && analyzed === pageCount.value) status.value = t('pdf.ocr')
            })
            .catch((reason: unknown) => {
                if (current === opening) error.value = errorMessage(reason)
            })
    } catch (reason) {
        if (current === opening) {
            pageCount.value = 0
            error.value = errorMessage(reason)
            await reader.close().catch(() => undefined)
        }
    } finally {
        if (current === opening) loading.value = false
    }
}

function historyReplace(id: string) {
    const path = location.pathname + (appearance.value.remember ? '?recent=' + encodeURIComponent(id) : '')
    window.history.replaceState(null, '', path)
}
const pendingFile = shallowRef<LocalPdf>()
const view = () => ({
    spread: spread.value,
    continuous: continuous.value,
    sidebarOpen: sidebarOpen.value,
    scale: scale.value,
})
let coverController: AbortController | undefined
async function remember(
    reader: PdfSession,
    id: string,
    name: string,
    source: string,
    pages: number,
    file?: LocalPdf,
) {
    const address = source ? new URL(source) : null
    const safe =
        address && !address.search && !address.hash && !address.username && !address.password
            ? address.href
            : ''
    const row = {
        id,
        title: name.slice(0, 1000),
        online: !!source,
        url: safe,
        pages,
        pinned: false,
        updatedAt: Date.now(),
        view: view(),
    }
    const controller = (coverController = new AbortController())
    try {
        await request('rememberPdf', row)
        if (controller.signal.aborted) return
        if (file && !(await fileLink(id, file))) error.value = t('recent.lost')
        if (controller.signal.aborted) return
        const canvas = document.createElement('canvas')
        try {
            await reader.drawThumbnail(1, canvas, 0, controller.signal)
            const cover = canvas.toDataURL('image/jpeg', 0.56)
            if (cover.length <= 30000 && !controller.signal.aborted) await request('pdfCover', { id, cover })
        } finally {
            canvas.width = canvas.height = 0
        }
    } catch {
        if (!controller.signal.aborted) error.value = t('recent.lost')
    }
}
async function openLocal(handle: LocalPdf, authorize = false) {
    try {
        if (authorize && (await handle.requestPermission()) !== 'granted') {
            error.value = t('recent.link')
            return
        }
        pendingFile.value = undefined
        const file = await handle.getFile()
        await open(new Uint8Array(await file.arrayBuffer()), file.name, '', handle)
    } catch {
        error.value = t('recent.link')
    }
}
async function chooseFile() {
    if (!pickPdf || !appearance.value.remember) {
        fileInput.value?.click()
        return
    }
    try {
        const [file] = await selectPdf()
        if (file) await openLocal(file)
    } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) fileInput.value?.click()
    }
}
async function resumeRecent(id: string | null) {
    try {
        const rows = await request('pdfHistory')
        const row = id
            ? rows.find((entry) => entry.id === id)
            : rows.sort((a, b) => b.updatedAt - a.updatedAt)[0]
        if (!row) {
            if (id) error.value = t('recent.link')
            return
        }
        if (row.online && row.url) {
            url.value = row.url
            if (await browser.permissions.contains({ origins: [new URL(row.url).origin + '/*'] }))
                await openUrl(true)
            else error.value = t('pdf.permissionRequired')
            return
        }
        if (!row.online) {
            const handle = await fileLink(row.id)
            if (handle && handle !== true) {
                if ((await handle.queryPermission()) === 'granted') await openLocal(handle)
                else pendingFile.value = handle
                return
            }
        }
        error.value = t('recent.link')
    } catch {
        error.value = t('recent.link')
    }
}
watch([spread, continuous, sidebarOpen, scale], () => {
    if (ready.value && appearance.value.remember)
        void request('pdfView', { id: documentId.value, view: view() }).catch(() => {
            error.value = t('recent.lost')
        })
})
async function fileChanged(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) await openFile(file)
}
async function openFile(file: File, handle?: LocalPdf) {
    if (loading.value) return
    loading.value = true
    try {
        await open(new Uint8Array(await file.arrayBuffer()), file.name, '', handle)
    } catch (reason) {
        error.value = errorMessage(reason)
    } finally {
        loading.value = false
    }
}

async function openUrl(authorized = false) {
    if (loading.value) return
    loading.value = true
    error.value = ''
    const controller = new AbortController()
    networkController = controller
    try {
        const parsed = new URL(url.value)
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error(t('pdf.invalidLink'))
        if (!authorized && !(await browser.permissions.request({ origins: [`${parsed.origin}/*`] })))
            throw new Error(t('pdf.permissionRequired'))
        const response = await fetch(parsed, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
            credentials: 'omit',
        })
        if (!response.ok) throw new Error(t('pdf.downloadError', { status: response.status }))
        const data = new Uint8Array(await response.arrayBuffer())
        if (controller.signal.aborted) return
        const pathName = parsed.pathname.split('/').pop() || t('pdf.onlinePdf')
        let file = pathName
        try {
            file = decodeURIComponent(pathName)
        } catch {
            // A malformed escape in the filename does not prevent reading the PDF.
        }
        await open(data, file, parsed.href)
    } catch (reason) {
        if (!controller.signal.aborted) error.value = errorMessage(reason)
    } finally {
        if (networkController === controller) {
            networkController = undefined
            loading.value = false
        }
    }
}

async function loadOutline() {
    if (!session || outline.value || outlineLoading.value) return
    const current = opening
    outlineLoading.value = true
    outlineError.value = ''
    try {
        const entries = await session.outline()
        if (current === opening) outline.value = entries
    } catch (reason) {
        if (current === opening) outlineError.value = errorMessage(reason)
    } finally {
        if (current === opening) outlineLoading.value = false
    }
}

async function jumpTo(entry: PdfOutlineEntry) {
    if (!entry.destination) return
    try {
        await session?.goToDestination(entry.destination)
        closeNarrowSidebar()
    } catch (reason) {
        outlineError.value = errorMessage(reason)
    }
}

watch([ready, sidebarOpen, sidebar], ([active, visible, tab]) => {
    if (active && visible && tab === 'outline') void loadOutline()
})

async function toggleBookmark() {
    if (!ready.value || bookmarkSaving.value) return
    const current = opening
    const item = { documentId: documentId.value, page: page.value }
    const saved = !bookmarked.value
    bookmarkSaving.value = true
    try {
        await request('setBookmark', { ...item, saved })
        if (current !== opening) return
        bookmarks.value = saved
            ? [...bookmarks.value, item].sort((a, b) => a.page - b.page)
            : bookmarks.value.filter((bookmark) => bookmark.page !== item.page)
    } catch (reason) {
        if (current === opening) error.value = errorMessage(reason)
    } finally {
        if (current === opening) bookmarkSaving.value = false
    }
}

async function sourceForWord(word: string, selectedPage?: number, fallback = ''): Promise<WordSource> {
    const number = selectedPage ?? session?.pageForWord(word) ?? page.value
    const source = {
        title: title.value.slice(0, 1000),
        url: sourceUrl.value.slice(0, 8000),
        page: number,
        documentId: documentId.value,
    }
    const context = fallback.length > word.length ? fallback : await session?.contextForWord(word, number)
    const sentence = (context || fallback).slice(0, 3000)
    const match =
        selectedPage === undefined ? tokenize(sentence).find((t) => t.key === word)?.text : undefined
    return { ...source, context: sentence, original: match !== word ? match : undefined }
}

async function loadSelectionTrigger() {
    try {
        const next = await request('selectionTrigger')
        selectionTrigger.value = next
        if (next === 'off') pendingSelection.value = undefined
    } catch {
        selectionTrigger.value = 'auto'
    }
}

async function select(text: string, position: HTMLElement | Range, number?: number, fallback = '') {
    pendingSelection.value = undefined
    const current = ++selecting
    try {
        const source = await sourceForWord(text, number, fallback)
        if (current !== selecting) return
        anchor.value = position
        selectedSource.value = { ...source, original: undefined }
        selected.value = source.original ?? text
    } catch (reason) {
        if (current === selecting) error.value = errorMessage(reason)
    }
}

function openPendingSelection() {
    const pending = pendingSelection.value
    if (!pending) return
    void select(pending.text, pending.anchor, pending.page, pending.fallback)
}

const menuPoint = ref<{ x: number; y: number }>()
const enabledActions = computed(() => selectionActions.filter((a) => appearance.value.menu[a]))
const { notice, run, undoId, undo } = useMenu(words, (range, text) => {
    const node = range.startContainer
    const layer = (node instanceof Element ? node : node.parentElement)?.closest('.textLayer')
    const item = layer?.closest<HTMLElement>('[data-page-number]')
    if (!layer || !item || !pages.value?.contains(item)) return
    const number = Number(item.dataset.pageNumber)
    const context = pdfSelectionContext(range, text, layer)
    return {
        open: (pos) => void select(text, pos, number, context),
        source: () => sourceForWord(text, number, context),
    }
})
function chooseMenu(action: (typeof selectionActions)[number]) {
    void run(action)
    menuPoint.value = undefined
}
function dismissMenu(event: KeyboardEvent) {
    if (event.key === 'Escape' && menuPoint.value) {
        event.preventDefault()
        menuPoint.value = undefined
    }
}
watch(menuPoint, (point, _, cleanup) => {
    if (!point) return
    window.addEventListener('keydown', dismissMenu, true)
    cleanup(() => window.removeEventListener('keydown', dismissMenu, true))
})
function showMenu(event: MouseEvent) {
    if (
        event.shiftKey ||
        !appearance.value.menu.enabled ||
        !enabledActions.value.length ||
        !window.getSelection()?.toString().trim() ||
        !(event.target instanceof Element) ||
        !event.target.closest('.textLayer')
    )
        return
    event.preventDefault()
    menuPoint.value = {
        x: Math.max(0, Math.min(event.clientX, innerWidth - 220)),
        y: Math.max(0, Math.min(event.clientY, innerHeight - 260)),
    }
}
function selection(event: MouseEvent | KeyboardEvent) {
    if ((event instanceof MouseEvent && event.button !== 0) || selectionTrigger.value === 'off') return
    const selection = window.getSelection()
    const text = selection?.toString().trim()
    if (!selection?.rangeCount || !text || text.length > 2000) return
    const range = selection.getRangeAt(0)
    const node = range.startContainer
    const element = node instanceof Element ? node : node.parentElement
    const layer = element?.closest('.textLayer')
    const sourcePage = layer?.closest<HTMLElement>('[data-page-number]')
    if (!layer || !sourcePage || !pages.value?.contains(sourcePage)) return
    const number = Number(sourcePage.dataset.pageNumber)
    if (!Number.isInteger(number) || number < 1 || number > pageCount.value) return
    const pos = selectionAnchor(selection)
    const context = pdfSelectionContext(range, text, layer)
    if (selectionTrigger.value === 'icon') {
        closeWordCard()
        pendingSelection.value = { text, anchor: pos, page: number, fallback: context }
        return
    }
    void select(text, pos, number, context)
}

function turn(target: number) {
    if (!ready.value) return
    session?.goTo(target)
    pageChanged(target)
    closeNarrowSidebar()
}

watch([spread, continuous], () => {
    if (ready.value) session?.setLayout({ spread: spread.value, continuous: continuous.value })
})

function changeScale(value: string) {
    scale.value = value
    session?.setScale(value)
}

function closeNarrowSidebar() {
    if (narrowScreen.matches) sidebarOpen.value = false
}

function rotate() {
    rotation.value = (rotation.value + 90) % 360
    session?.rotate()
}

function closeWordCard() {
    selecting++
    pendingSelection.value = undefined
    selected.value = ''
    anchor.value = undefined
}

function onPanelDragStart() {
    if (anchor.value instanceof HTMLElement) closeWordCard()
}

let stopTransfer: (() => void) | undefined
onMounted(() => {
    if (container.value && pages.value) {
        session = new PdfSession(container.value, pages.value, pageChanged, (value) => {
            zoom.value = value
        })
        session.highlight(words.value ?? [], highlighting.value, readingForms.value)
    }
    void refresh()
    void loadSelectionTrigger()
    unsubscribe = onVocabularyChanged(() => void refresh())
    unsubscribeReading = onReadingChanged((change) => {
        if (change === 'selectionTrigger') void loadSelectionTrigger()
    })
    window.addEventListener('pagehide', flushProgress)
    narrowScreen.addEventListener('change', closeNarrowSidebar)
    const query = new URLSearchParams(location.search)
    const token = query.get('launch')
    if (token) {
        loading.value = true
        stopTransfer = receiveDocument(
            token,
            (source) => {
                loading.value = false
                if ('file' in source) void openFile(source.file, source.handle)
                else {
                    url.value = source.url
                    void openUrl(true)
                }
            },
            () => {
                loading.value = false
                error.value = t('recent.retry')
            },
        )
        return
    }
    if (!url.value && (query.has('recent') || query.has('resume'))) void resumeRecent(query.get('recent'))
    const parsed = URL.canParse(url.value) ? new URL(url.value) : null
    if (parsed && ['http:', 'https:'].includes(parsed.protocol)) {
        void browser.permissions
            .contains({ origins: [`${parsed.origin}/*`] })
            .then((allowed) => {
                if (allowed && url.value === parsed.href && session) void openUrl(true)
            })
            .catch(() => undefined)
    }
})
onBeforeUnmount(() => {
    stopTransfer?.()
    coverController?.abort()
    opening++
    selecting++
    refreshing++
    flushProgress()
    window.removeEventListener('pagehide', flushProgress)
    narrowScreen.removeEventListener('change', closeNarrowSidebar)
    networkController?.abort()
    unsubscribe?.()
    unsubscribeReading?.()
    void session?.destroy().catch(() => undefined)
    session = undefined
})
</script>

<template>
    <main class="pdf-reader" :class="{ 'reader-light': light }">
        <input
            ref="fileInput"
            type="file"
            hidden
            accept="application/pdf,.pdf"
            :disabled="loading"
            @change="fileChanged"
        />
        <ReaderToolbar
            v-model:sidebar="sidebarOpen"
            v-model:spread="spread"
            v-model:continuous="continuous"
            v-model:light="light"
            v-model:panel="panelVisible"
            v-model:url="url"
            :page="page"
            :total="pageCount"
            :title="title"
            :ready="ready"
            :loading="loading"
            :zoom="zoom"
            :scale="scale"
            :bookmarked="bookmarked"
            :saving="bookmarkSaving"
            :spotlight="highlighting"
            :set-spotlight="setSpotlight"
            @file="chooseFile()"
            @link="openUrl()"
            @bookmark="toggleBookmark"
            @jump="turn"
            @step="session?.step($event)"
            @zoom="changeScale"
            @rotate="rotate"
        />
        <div v-if="error" class="reader-error reader-controls" role="alert">
            {{ error }}
            <button :aria-label="t('pdf.dismiss')" @click="error = ''"><X /></button>
        </div>
        <div v-if="!pageCount" class="reader-welcome reader-controls">
            <h1>{{ t('pdf.emptyTitle') }}</h1>
            <button v-if="pendingFile" class="reader-open" @click="openLocal(pendingFile, true)">
                {{ t('recent.grant') }}
            </button>
            <p>{{ t('pdf.emptyHint') }}</p>
            <button class="reader-open" :disabled="loading" @click="chooseFile()">
                <FolderOpen />
                {{ loading ? t('pdf.opening') : t('pdf.openFile') }}
            </button>
            <form @submit.prevent="openUrl()">
                <input
                    v-model="url"
                    :placeholder="t('pdf.urlPlaceholder')"
                    :aria-label="t('pdf.urlPlaceholder')"
                    required
                />
                <button :disabled="loading">{{ t('pdf.openLink') }}</button>
            </form>
            <p>{{ t('pdf.textLayerHint') }}</p>
        </div>
        <div v-show="pageCount" class="reader-body">
            <aside
                v-if="sidebarOpen && ready && session"
                class="reader-sidebar reader-controls"
                :aria-label="t('pdf.documentOutline')"
            >
                <nav>
                    <button
                        v-for="tab in tabs"
                        :key="tab.id"
                        :aria-pressed="sidebar === tab.id"
                        @click="sidebar = tab.id"
                    >
                        <component :is="tab.icon" />
                        {{ tab.title }}
                    </button>
                </nav>
                <PdfThumbnails
                    v-if="sidebar === 'preview'"
                    :key="rotation"
                    :session="session"
                    :count="pageCount"
                    :current="page"
                    :rotation="rotation"
                    @jump="turn"
                />
                <div v-else-if="sidebar === 'outline'" class="reader-list">
                    <p v-if="outlineLoading" role="status">{{ t('pdf.loadingOutline') }}</p>
                    <p v-else-if="outlineError" role="alert">
                        {{ outlineError }}
                        <button @click="loadOutline">{{ t('common.retry') }}</button>
                    </p>
                    <p v-else-if="!outline?.length">{{ t('pdf.emptyOutline') }}</p>
                    <PdfOutline v-else :entries="outline" :session="session" :current="page" @jump="jumpTo" />
                </div>
                <div v-else class="reader-list">
                    <p v-if="!bookmarks.length">{{ t('pdf.bookmarkHint') }}</p>
                    <ul v-else class="pdf-navigation">
                        <li
                            v-for="bookmark in bookmarks"
                            :key="bookmark.page"
                            :class="{ current: page === bookmark.page }"
                        >
                            <button
                                class="outline-title"
                                :aria-current="page === bookmark.page ? 'page' : undefined"
                                @click="turn(bookmark.page)"
                            >
                                <Bookmark />
                                {{ t('pdf.bookmarkPage', { page: bookmark.page }) }}
                            </button>
                        </li>
                    </ul>
                </div>
                <footer>
                    <button :disabled="bookmarkSaving" :aria-pressed="bookmarked" @click="toggleBookmark">
                        <Bookmark :fill="bookmarked ? 'currentColor' : 'none'" />
                        {{ bookmarked ? t('pdf.removeBookmark') : t('pdf.addBookmark') }}
                    </button>
                    <span>{{ t('pdf.bookmarkPage', { page }) }}</span>
                </footer>
            </aside>
            <div class="pdf-stage" @pointerdown="closeNarrowSidebar">
                <div
                    ref="container"
                    class="pdf-scroll"
                    :aria-label="t('pdf.document')"
                    tabindex="0"
                    @contextmenu="showMenu"
                    @mouseup="selection"
                    @keyup.shift="selection"
                >
                    <div ref="pages" class="pdfViewer"></div>
                </div>
            </div>
        </div>
        <div v-if="notice" class="quick-notice" role="status">
            {{ notice }}
            <button v-if="undoId" type="button" @click="undo">{{ t('undoAdd') }}</button>
        </div>
        <div
            v-if="menuPoint"
            class="pdf-menu-screen"
            @pointerdown.self="menuPoint = undefined"
            @contextmenu.prevent="menuPoint = undefined"
        >
            <div
                class="pdf-menu"
                :style="{ left: menuPoint.x + 'px', top: menuPoint.y + 'px' }"
                @mousedown.prevent
            >
                <button v-for="action in enabledActions" :key="action" @click="chooseMenu(action)">
                    {{ t(action) }}
                </button>
                <small>{{ t('nativeMenu') }}</small>
            </div>
        </div>
        <ReadingPanel
            v-if="ready && panelVisible"
            standalone
            :source-id="documentId"
            :source-for-word="sourceForWord"
            :words="words"
            :counts="counts"
            :reload-words="reloadWords"
            :status="status"
            :highlighted="highlighting"
            :set-spotlight="setSpotlight"
            @close="panelVisible = false"
            @select="select"
            @drag-start="onPanelDragStart"
        />
        <SelectionTriggerIcon
            v-if="pendingSelection"
            :anchor="pendingSelection.anchor"
            :boundary="container"
            @open="openPendingSelection"
            @close="pendingSelection = undefined"
        />
        <FloatingWordCard
            v-if="selected && anchor"
            :text="selected"
            :source="selectedSource"
            :rating="selectedRating"
            :anchor="anchor"
            :boundary="anchorBoundary"
            :spotlight="{ enabled: highlighting, setEnabled: setSpotlight }"
            @saved="refresh"
            @close="closeWordCard"
        />
    </main>
</template>
