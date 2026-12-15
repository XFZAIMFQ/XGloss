<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, ChevronRight } from '@lucide/vue'
import type { PdfOutlineEntry, PdfSession } from '../../features/pdf/pdf-session'
import { t } from '../../i18n'

const props = defineProps<{ entries: PdfOutlineEntry[]; session: PdfSession; current: number }>()
defineEmits<{ jump: [entry: PdfOutlineEntry] }>()
const expanded = ref(new Set<number>())
const rows = computed(() => {
    const result = []
    let depth = 0
    for (const [index, entry] of props.entries.entries()) {
        if (entry.depth > depth) continue
        const children = (props.entries[index + 1]?.depth ?? 0) > entry.depth
        result.push({ index, entry, children })
        depth = entry.depth + Number(expanded.value.has(index))
    }
    return result
})
const pageNumbers = ref(new Map<number, number>())
const currentIndex = computed(() => {
    let selected = -1
    let last = 0
    for (const { index } of rows.value) {
        const page = pageNumbers.value.get(index)
        if (page && page <= props.current && page >= last) {
            selected = index
            last = page
        }
    }
    return selected
})

// Resolve only expanded branches. A broken destination must not hide the rest of the outline.
watch(
    rows,
    async (items, _, onCleanup) => {
        let cancelled = false
        onCleanup(() => {
            cancelled = true
        })
        for (const { index, entry } of items) {
            if (cancelled) return
            if (!entry.destination || pageNumbers.value.has(index)) continue
            const page = await props.session.destinationPage(entry.destination).catch(() => undefined)
            if (page && !cancelled) pageNumbers.value.set(index, page)
        }
    },
    { immediate: true },
)

function toggle(index: number) {
    if (!expanded.value.delete(index)) expanded.value.add(index)
}
</script>

<template>
    <ul class="pdf-navigation">
        <li
            v-for="{ index, entry, children } in rows"
            :key="index"
            :class="{ current: index === currentIndex }"
            :style="{ paddingInlineStart: Math.min(7, entry.depth) * 12 + 'px' }"
        >
            <button
                v-if="children"
                class="outline-toggle"
                :aria-label="t(expanded.has(index) ? 'pdf.collapse' : 'pdf.expand', { title: entry.title })"
                :aria-expanded="expanded.has(index)"
                @click="toggle(index)"
            >
                <ChevronDown v-if="expanded.has(index)" :size="15" />
                <ChevronRight v-else :size="15" />
            </button>
            <span v-else class="outline-toggle"></span>
            <button
                class="outline-title"
                :disabled="!entry.destination && !children"
                :aria-current="index === currentIndex ? 'location' : undefined"
                @click="entry.destination ? $emit('jump', entry) : toggle(index)"
            >
                <span>{{ entry.title }}</span>
                <small aria-hidden="true">{{ pageNumbers.get(index) }}</small>
            </button>
        </li>
    </ul>
</template>
