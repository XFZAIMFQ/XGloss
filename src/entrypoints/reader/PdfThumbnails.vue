<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { PdfSession } from '../../features/pdf/pdf-session'

const props = defineProps<{ session: PdfSession; count: number; current: number; rotation: number }>()
defineEmits<{ jump: [page: number] }>()
const viewport = ref<HTMLDivElement>()
const rowHeight = 162
const firstRow = ref(0)
const rows = ref(1)
const total = computed(() => Math.ceil(props.count / 2))
const visible = computed(() => {
    const start = Math.max(0, firstRow.value - 1) * 2
    const end = Math.min(props.count, (firstRow.value + rows.value + 1) * 2)
    return Array.from({ length: end - start }, (_, i) => start + i + 1)
})
const failed = ref(new Set<number>())
const pending = new Map<number, HTMLCanvasElement>()
let active: { number: number; controller: AbortController } | undefined

// A single render job, two columns and at most 24 small backing buffers, including overscan.
async function drain() {
    if (active) return
    for (const [number, canvas] of pending) {
        pending.delete(number)
        const controller = new AbortController()
        active = { number, controller }
        try {
            await props.session.drawThumbnail(number, canvas, props.rotation, controller.signal)
        } catch {
            if (!controller.signal.aborted) failed.value.add(number)
        } finally {
            active = undefined
        }
    }
}

function release(number: number, canvas: HTMLCanvasElement) {
    pending.delete(number)
    if (active?.number === number) active.controller.abort()
    failed.value.delete(number)
    canvas.width = canvas.height = 0
}

const vThumbnail = {
    mounted(canvas: HTMLCanvasElement, { value }: { value: number }) {
        pending.set(value, canvas)
        void drain()
    },
    beforeUnmount(canvas: HTMLCanvasElement, { value }: { value: number }) {
        release(value, canvas)
    },
}

function updateWindow() {
    const el = viewport.value
    if (!el) return
    rows.value = Math.min(10, Math.ceil(el.clientHeight / rowHeight) + 1)
    firstRow.value = Math.floor(el.scrollTop / rowHeight)
}
function followPage() {
    const el = viewport.value
    if (!el) return
    const top = Math.floor((props.current - 1) / 2) * rowHeight
    if (top < el.scrollTop || top + rowHeight > el.scrollTop + el.clientHeight)
        el.scrollTop = top - (el.clientHeight - rowHeight) / 2
    updateWindow()
}
const resize = new ResizeObserver(updateWindow)
watch(() => props.current, followPage)
onMounted(() => {
    if (viewport.value) resize.observe(viewport.value)
    followPage()
})
onBeforeUnmount(() => {
    resize.disconnect()
    pending.clear()
    active?.controller.abort()
})
</script>

<template>
    <div ref="viewport" class="pdf-thumbnails" @scroll="updateWindow">
        <div :style="{ height: total * rowHeight + 'px', position: 'relative' }">
            <button
                v-for="n in visible"
                :key="n"
                :aria-current="n === current ? 'page' : undefined"
                :aria-label="t('pdf.bookmarkPage', { page: n })"
                :style="{
                    top: Math.floor((n - 1) / 2) * rowHeight + 'px',
                    left: n % 2 ? '0' : '50%',
                    height: rowHeight + 'px',
                }"
                @click="$emit('jump', n)"
            >
                <span class="thumbnail-image">
                    <canvas v-thumbnail="n" width="0" height="0" aria-hidden="true"></canvas>
                    <span v-if="failed.has(n)">{{ t('pdf.previewError') }}</span>
                </span>
                {{ n }}
            </button>
        </div>
    </div>
</template>
