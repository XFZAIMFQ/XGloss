<script setup lang="ts">
import { computed, ref } from 'vue'
import {
    BookA,
    BookOpen,
    Bookmark,
    ChevronLeft,
    ChevronRight,
    Ellipsis,
    FolderOpen,
    Minus,
    Moon,
    PanelLeft,
    Plus,
    RotateCw,
    Scan,
    Settings,
    Sun,
} from '@lucide/vue'
import { t } from '../../i18n'
import BrandLogo from '../../components/BrandLogo.vue'
import SpotlightButton from '../../components/SpotlightButton.vue'

const props = defineProps<{
    title: string
    page: number
    total: number
    ready: boolean
    loading: boolean
    scale: string
    zoom: number
    bookmarked: boolean
    saving: boolean
    spotlight: boolean
    setSpotlight: (enabled: boolean) => Promise<void>
}>()
const emit = defineEmits<{
    jump: [page: number]
    step: [direction: -1 | 1]
    zoom: [scale: string]
    rotate: []
    file: []
    link: []
    bookmark: []
}>()
const sidebar = defineModel<boolean>('sidebar', { required: true })
const spread = defineModel<boolean>('spread', { required: true })
const continuous = defineModel<boolean>('continuous', { required: true })
const panel = defineModel<boolean>('panel', { required: true })
const light = defineModel<boolean>('light', { required: true })
const url = defineModel<string>('url', { required: true })
const menu = ref<HTMLDivElement>()
const steps = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5]
const smaller = computed(() => steps.findLast((n) => n < props.zoom - 0.001))
const larger = computed(() => steps.find((n) => n > props.zoom + 0.001))
const percent = computed(() => Math.round(props.zoom * 100) + '%')
const fit = computed(() => (props.scale === 'page-fit' ? 'page-width' : 'page-fit'))
const fitTitle = computed(() => (fit.value === 'page-width' ? t('pdf.fitWidth') : t('pdf.fitPage')))
function jump(event: Event) {
    const input = event.target as HTMLInputElement
    const n = Number(input.value)
    const target = Number.isInteger(n) && n > 0 ? Math.min(n, props.total) : props.page
    input.value = String(target)
    if (target !== props.page) emit('jump', target)
}
function openLink() {
    menu.value?.hidePopover()
    emit('link')
}
</script>

<template>
    <header class="reader-toolbar reader-controls">
        <div class="reader-start">
            <button
                v-if="total"
                :aria-label="t('pdf.sidebar')"
                :title="t('pdf.sidebar')"
                :aria-expanded="sidebar"
                @click="sidebar = !sidebar"
            >
                <PanelLeft />
            </button>
            <a
                class="reader-brand"
                href="library.html"
                :title="t('common.library')"
                :aria-label="t('common.library')"
            >
                <BrandLogo :size="25" />
            </a>
            <span class="document-title" :title="total ? title : 'XGloss'">
                {{ total ? title : 'XGloss' }}
            </span>
        </div>
        <fieldset v-if="total" class="page-toolbar" :disabled="!ready">
            <div class="reader-group">
                <button
                    :disabled="page <= 1"
                    :aria-label="t('common.previousPage')"
                    :title="t('common.previousPage')"
                    @click="emit('step', -1)"
                >
                    <ChevronLeft />
                </button>
                <input
                    :value="page"
                    :aria-label="t('pdf.page')"
                    type="number"
                    min="1"
                    :max="total"
                    @change="jump"
                    @keydown.enter="($event.target as HTMLInputElement).blur()"
                />
                <span class="reader-total">/ {{ total }}</span>
                <button
                    :disabled="page >= total || (spread && page % 2 === 1 && page + 1 === total)"
                    :aria-label="t('common.nextPage')"
                    :title="t('common.nextPage')"
                    @click="emit('step', 1)"
                >
                    <ChevronRight />
                </button>
            </div>
            <div class="reader-group">
                <button
                    :disabled="!smaller"
                    :aria-label="t('pdf.zoomOut')"
                    :title="t('pdf.zoomOut')"
                    @click="emit('zoom', String(smaller))"
                >
                    <Minus />
                </button>
                <label class="zoom-picker">
                    <span aria-hidden="true">{{ percent }}</span>
                    <select
                        :value="scale"
                        :aria-label="t('pdf.zoom')"
                        :title="t('pdf.zoom')"
                        @change="emit('zoom', ($event.target as HTMLSelectElement).value)"
                    >
                        <option value="page-fit">{{ t('pdf.fitPage') }}</option>
                        <option value="page-width">{{ t('pdf.fitWidth') }}</option>
                        <option v-for="n in steps" :key="n" :value="String(n)">
                            {{ Math.round(n * 100) }}%
                        </option>
                    </select>
                </label>
                <button
                    :disabled="!larger"
                    :aria-label="t('pdf.zoomIn')"
                    :title="t('pdf.zoomIn')"
                    @click="emit('zoom', String(larger))"
                >
                    <Plus />
                </button>
            </div>
            <div class="reader-group">
                <button :aria-label="fitTitle" :title="fitTitle" @click="emit('zoom', fit)"><Scan /></button>
                <button :aria-label="t('pdf.rotate')" :title="t('pdf.rotate')" @click="emit('rotate')">
                    <RotateCw />
                </button>
                <button
                    :aria-pressed="spread"
                    :aria-label="t('pdf.twoPages')"
                    :title="t('pdf.twoPages')"
                    @click="spread = !spread"
                >
                    <BookOpen />
                </button>
            </div>
        </fieldset>
        <div class="reader-end">
            <template v-if="total">
                <SpotlightButton :enabled="spotlight" :set-enabled="setSpotlight">
                    <span>{{ t('pdf.spotlight') }}</span>
                </SpotlightButton>
                <button
                    :aria-pressed="panel"
                    :aria-label="t('pdf.vocabularyPanel')"
                    :title="t('pdf.vocabularyPanel')"
                    @click="panel = !panel"
                >
                    <BookA />
                </button>
            </template>
            <button popovertarget="reader-options" :aria-label="t('pdf.more')" :title="t('pdf.more')">
                <Ellipsis />
            </button>
        </div>
        <div id="reader-options" ref="menu" popover="auto" class="reader-menu">
            <template v-if="total">
                <button
                    :disabled="loading"
                    popovertarget="reader-options"
                    popovertargetaction="hide"
                    @click="emit('file')"
                >
                    <FolderOpen />
                    {{ t('pdf.openFile') }}
                </button>
                <form @submit.prevent="openLink">
                    <input
                        v-model="url"
                        :placeholder="t('pdf.urlPlaceholder')"
                        :aria-label="t('pdf.urlPlaceholder')"
                        required
                    />
                    <button :disabled="loading">{{ t('pdf.openLink') }}</button>
                </form>
                <hr />
                <button
                    :disabled="!ready || saving"
                    popovertarget="reader-options"
                    popovertargetaction="hide"
                    @click="emit('bookmark')"
                >
                    <Bookmark :fill="bookmarked ? 'currentColor' : 'none'" />
                    {{ bookmarked ? t('pdf.removeBookmark') : t('pdf.addBookmark') }}
                </button>
                <label>
                    {{ t('pdf.scroll') }}
                    <select v-model="continuous" :disabled="!ready" :aria-label="t('pdf.scroll')">
                        <option :value="true">{{ t('pdf.continuous') }}</option>
                        <option :value="false">{{ t('pdf.paginated') }}</option>
                    </select>
                </label>
                <hr />
            </template>
            <button @click="light = !light">
                <Moon v-if="light" />
                <Sun v-else />
                {{ light ? t('pdf.dark') : t('pdf.light') }}
            </button>
            <a href="options.html" target="_blank" rel="noopener">
                <Settings />
                {{ t('common.settings') }}
            </a>
        </div>
    </header>
</template>
