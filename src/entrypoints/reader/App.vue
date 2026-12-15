<script setup lang="ts">
import { t } from '../../i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { browser } from 'wxt/browser'
import { PdfSession, type PdfOutlineEntry } from '../../features/pdf/pdf-session'
import { normalizeWord } from '../../domain/vocabulary'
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
const light = ref(false)
const zoom = ref(1)
const rotation = ref(0)
const pageCount = ref(0)
const scale = ref('page-fit')
const spread = ref(window.innerWidth >= 1200)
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
    { id: 'outline', icon: ListTree, title: t('pdf.outline') },
    { id: 'preview', icon: LayoutGrid, title: t('pdf.preview') },
    { id: 'bookmarks', icon: Bookmark, title: t('pdf.bookmarks') },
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
const selectedRating = computed(() => words.value?.find((word) => word.key === normalizeWord(selected.value)))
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
    session?.highlight(words.value ?? [], enabled)
})

async function reloadWords(): Promise<Word[]> {
    const generation = ++refreshing
    const result = await request('words')
    if (generation === refreshing) {
        words.value = result
        session?.highlight(result, highlighting.value)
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

async function open(data: Uint8Array, name: string, source: string) {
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
        const [progress, saved] = await Promise.allSettled([
            request('getProgress', id),
            request('bookmarks', id),
        ])
        if (current !== opening) return
        if (progress.status === 'rejected') error.value = errorMessage(progress.reason)
        if (saved.status === 'rejected') error.value = errorMessage(saved.reason)
        else bookmarks.value = saved.value
        const restored = progress.status === 'fulfilled' ? (progress.value?.page ?? 1) : 1
        pageCount.value = document.numPages
        pageChanged(Math.min(restored, document.numPages))
        await nextTick()
        if (current !== opening) return
        await reader.show(page.value, scale.value, { spread: spread.value, continuous: continuous.value })
        if (current !== opening) return
        ready.value = true
        pageChanged(page.value)
        reader.highlight(words.value ?? [], highlighting.value)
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

async function fileChanged(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file || loading.value) return
    loading.value = true
    try {
        await open(new Uint8Array(await file.arrayBuffer()), file.name, '')
    } catch (reason) {
        error.value = errorMessage(reason)
    } finally {
        loading.value = false
        input.value = ''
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

async function sourceForWord(
    word: string,
    number = session?.pageForWord(word) ?? page.value,
    fallback = '',
): Promise<WordSource> {
    const source = {
        title: title.value.slice(0, 1000),
        url: sourceUrl.value.slice(0, 8000),
        page: number,
        documentId: documentId.value,
    }
    const context = fallback.length > word.length ? fallback : await session?.contextForWord(word, number)
    return { ...source, context: (context || fallback).slice(0, 3000) }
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
        selectedSource.value = source
        selected.value = text
    } catch (reason) {
        if (current === selecting) error.value = errorMessage(reason)
    }
}

function openPendingSelection() {
    const pending = pendingSelection.value
    if (!pending) return
    void select(pending.text, pending.anchor, pending.page, pending.fallback)
}

function selection() {
    if (selectionTrigger.value === 'off') return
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

onMounted(() => {
    if (container.value && pages.value) {
        session = new PdfSession(container.value, pages.value, pageChanged, (value) => {
            zoom.value = value
        })
        session.highlight(words.value ?? [], highlighting.value)
    }
    void refresh()
    void loadSelectionTrigger()
    unsubscribe = onVocabularyChanged(() => void refresh())
    unsubscribeReading = onReadingChanged((change) => {
        if (change === 'selectionTrigger') void loadSelectionTrigger()
    })
    window.addEventListener('pagehide', flushProgress)
    narrowScreen.addEventListener('change', closeNarrowSidebar)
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
            @file="fileInput?.click()"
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
            <p>{{ t('pdf.emptyHint') }}</p>
            <button class="reader-open" :disabled="loading" @click="fileInput?.click()">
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
                    @mouseup="selection"
                    @keyup.shift="selection"
                >
                    <div ref="pages" class="pdfViewer"></div>
                </div>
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
