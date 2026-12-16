<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { launchReader } from '../../features/pdf/launch'
import { pickPdf, selectPdf, type LocalPdf } from '../../features/pdf/file-access'
import { Link2, FileText, FolderOpen, Pin, PinOff, Search, Trash2, ArrowUpRight } from '@lucide/vue'
import { browser } from 'wxt/browser'
import { t, locale } from '../../i18n'
import { request, type Operations } from '../../platform/messages'
import { appearance } from '../../platform/appearance'
import { errorMessage } from '../../domain/models'

const picker = ref<HTMLInputElement>()
const link = ref('')
const dragging = ref(false)
const busy = ref(false)

async function perform(action: () => Promise<void>) {
    if (busy.value) return
    error.value = ''
    busy.value = true
    try {
        await action()
    } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) error.value = errorMessage(e)
    } finally {
        busy.value = false
    }
}

async function sendFile(file?: File, handle?: LocalPdf) {
    if (!file || (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf'))
        throw new Error(t('recent.invalid'))
    await launchReader({ file, handle })
}

async function choose() {
    if (!pickPdf || !appearance.value.remember) return picker.value?.click()
    let handle
    try {
        ;[handle] = await selectPdf()
    } catch (e) {
        if (!(e instanceof DOMException && e.name === 'AbortError')) picker.value?.click()
        return
    }
    if (handle) await sendFile(await handle.getFile(), handle)
}
function selected() {
    const input = picker.value
    const file = input?.files?.[0]
    if (input) input.value = ''
    if (file) void perform(() => sendFile(file))
}
async function submitLink() {
    const parsed = URL.canParse(link.value) ? new URL(link.value) : null
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password)
        throw new Error(t('pdf.invalidLink'))
    if (!(await browser.permissions.request({ origins: [parsed.origin + '/*'] })))
        throw new Error(t('pdf.permissionRequired'))
    await launchReader({ url: parsed.href })
    link.value = ''
}
function drag(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    dragging.value = true
}
function leave(event: DragEvent) {
    if (!event.relatedTarget) dragging.value = false
}
function drop(event: DragEvent) {
    dragging.value = false
    const transfer = event.dataTransfer
    if (!transfer?.types.includes('Files')) return
    event.preventDefault()
    const file = transfer.files.length === 1 ? transfer.files[0] : undefined
    const item = transfer.items[0] as DataTransferItem & {
        getAsFileSystemHandle?: () => Promise<LocalPdf | null>
    }
    void perform(async () => {
        const handle =
            file && appearance.value.remember ? await item?.getAsFileSystemHandle?.().catch(() => null) : null
        await sendFile(file, handle?.kind === 'file' ? handle : undefined)
    })
}
onMounted(() => {
    window.addEventListener('dragover', drag)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
})
onBeforeUnmount(() => {
    window.removeEventListener('dragover', drag)
    window.removeEventListener('dragleave', leave)
    window.removeEventListener('drop', drop)
})

const rows = ref<Operations['pdfHistory']['output']>([]),
    query = ref(''),
    error = ref('')
const filtered = computed(() =>
    rows.value.filter((x) => x.title.toLowerCase().includes(query.value.trim().toLowerCase())),
)
const latest = computed(() =>
    rows.value.reduce<(typeof rows.value)[number] | undefined>(
        (a, b) => (!a || b.updatedAt > a.updatedAt ? b : a),
        undefined,
    ),
)
async function refresh() {
    try {
        rows.value = await request('pdfHistory')
    } catch (e) {
        error.value = errorMessage(e)
    }
}
onMounted(() => {
    void refresh()
    window.addEventListener('focus', refresh)
})
onBeforeUnmount(() => window.removeEventListener('focus', refresh))
async function edit(action: 'pin' | 'remove' | 'clear', id?: string) {
    if (action === 'clear' && !confirm(t('recent.confirm'))) return
    try {
        await request('editHistory', { action, id })
        await refresh()
    } catch (e) {
        error.value = errorMessage(e)
    }
}
async function open(id: string) {
    const url = browser.runtime.getURL('/reader.html') + '?recent=' + encodeURIComponent(id)
    try {
        const existing = (await browser.tabs.query({ currentWindow: true })).find((tab) => tab.url === url)
        if (existing?.id) await browser.tabs.update(existing.id, { active: true })
        else await browser.tabs.create({ url })
    } catch (e) {
        error.value = errorMessage(e)
    }
}
</script>
<template>
    <div class="pdf-library">
        <div class="tools">
            <h2>{{ t('recent.title') }}</h2>
            <input ref="picker" type="file" hidden accept="application/pdf,.pdf" @change="selected" />
            <button class="primary" :disabled="busy" @click="perform(choose)">
                <FolderOpen :size="16" />
                {{ t('recent.open') }}
            </button>
        </div>
        <div class="open-bar">
            <button class="drop-hint quiet" :disabled="busy" @click="perform(choose)">
                <FileText :size="17" />
                {{ t('recent.drop') }}
            </button>
            <form @submit.prevent="perform(submitLink)">
                <Link2 :size="17" />
                <input
                    v-model.trim="link"
                    :placeholder="t('pdf.urlPlaceholder')"
                    :aria-label="t('pdf.urlPlaceholder')"
                    :disabled="busy"
                />
                <button :disabled="busy || !link">{{ t('pdf.openLink') }}</button>
            </form>
        </div>
        <div v-if="dragging" class="drop-overlay">
            <FileText :size="32" />
            {{ t('recent.drop') }}
        </div>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <p v-if="!appearance.remember" class="muted">{{ t('recent.off') }}</p>
        <button v-if="latest && !query" class="resume" @click="open(latest.id)">
            <img v-if="latest.cover" alt="" :src="latest.cover" />
            <FileText v-else :size="48" />
            <span>
                <small>{{ t('library.continueReading') }}</small>
                <strong>{{ latest.title }}</strong>
                <progress :max="latest.pages" :value="latest.page"></progress>
                <small>
                    {{ t('recent.progress', { page: latest.page, pages: latest.pages }) }} ·
                    {{ ((100 * latest.page) / latest.pages).toFixed(1) }}%
                </small>
            </span>
            <ArrowUpRight :size="21" />
        </button>
        <div v-if="rows.length" class="tools">
            <label>
                <Search :size="16" />
                <input
                    v-model="query"
                    type="search"
                    :placeholder="t('recent.search')"
                    :aria-label="t('recent.search')"
                />
            </label>
            <button class="quiet" @click="edit('clear')">{{ t('recent.clear') }}</button>
        </div>
        <div v-for="row in filtered" :key="row.id" class="pdf-row">
            <button class="document quiet" @click="open(row.id)">
                <img v-if="row.cover" alt="" :src="row.cover" loading="lazy" />
                <FileText v-else :size="28" />
                <span>
                    <strong>{{ row.title }}</strong>
                    <small>
                        {{ row.online ? t('recent.online') : t('recent.local') }} ·
                        {{ new Date(row.updatedAt).toLocaleString(locale) }}
                    </small>
                </span>
                <small>{{ t('recent.progress', { page: row.page, pages: row.pages }) }}</small>
            </button>
            <button
                class="icon-button"
                :aria-pressed="row.pinned"
                :title="row.pinned ? t('recent.unpin') : t('recent.pin')"
                :aria-label="row.pinned ? t('recent.unpin') : t('recent.pin')"
                @click="edit('pin', row.id)"
            >
                <component :is="row.pinned ? PinOff : Pin" :size="16" />
            </button>
            <button
                class="icon-button"
                :title="t('recent.remove')"
                :aria-label="t('recent.remove')"
                @click="edit('remove', row.id)"
            >
                <Trash2 :size="16" />
            </button>
        </div>
        <div v-if="!filtered.length" class="empty">
            <FileText :size="36" />
            <p>{{ rows.length ? t('recent.noMatch') : t('recent.none') }}</p>
        </div>
    </div>
</template>
<style scoped>
.pdf-library {
    max-width: 1100px;
    margin: auto;
}
.open-bar,
form,
.drop-overlay {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--muted);
}
.open-bar {
    flex-wrap: wrap;
    justify-content: space-between;
    border: 1px dashed var(--line);
    padding: 12px;
    border-radius: 12px;
    margin-bottom: 20px;
}
.drop-hint {
    color: var(--muted);
    padding: 6px;
}
form {
    flex: 1 1 310px;
    max-width: 480px;
    min-width: 0;
}
form input {
    flex: 1;
    min-width: 0;
}
.drop-overlay {
    position: fixed;
    inset: 14px;
    z-index: 1000;
    pointer-events: none;
    justify-content: center;
    background: color-mix(in srgb, var(--surface) 94%, transparent);
    border: 2px dashed var(--lime);
    border-radius: 16px;
    font-size: 18px;
    color: var(--ink);
}
.tools,
.pdf-row,
label,
.document,
.resume {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
}
.tools {
    justify-content: space-between;
    margin: 18px 0;
}
label {
    color: var(--muted);
}
.pdf-row {
    border-bottom: 1px solid var(--line);
    padding: 7px 0;
}
.document,
.resume {
    justify-content: flex-start;
    height: auto;
    text-align: left;
    padding: 12px;
    flex: 1;
}
.resume {
    width: 100%;
    padding: 22px;
    gap: 22px;
    background: linear-gradient(115deg, var(--surface), color-mix(in srgb, var(--lime) 9%, var(--surface)));
    border-radius: 12px;
}
img {
    width: 32px;
    box-shadow: 0 2px 7px #0002;
}
.resume img {
    width: 84px;
}
span {
    display: grid;
    min-width: 0;
    gap: 5px;
    flex: 1;
}
small {
    color: var(--muted);
    font-size: 12px;
}
strong {
    font-size: 14px;
    overflow: hidden;
    text-overflow: ellipsis;
}
.resume strong {
    font-size: 20px;
}
progress {
    accent-color: var(--lime);
    max-width: 340px;
    width: 95%;
    height: 9px;
    margin: 6px 0;
}
[aria-pressed='true'] {
    color: var(--lime);
}
.empty {
    padding: 60px 14px;
    text-align: center;
    color: var(--muted);
    border: 1px dashed var(--line);
    border-radius: 12px;
}
@media (max-width: 720px) {
    .document > small {
        display: none;
    }
    .tools {
        flex-wrap: wrap;
    }
}
</style>
