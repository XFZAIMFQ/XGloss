import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import { browser } from 'wxt/browser'
import { t } from '../../i18n'
import { selectionAnchor } from './selection-anchor'
import { request } from '../../platform/messages'
import { readingForms } from '../../platform/appearance'
import { menuMessage, selectionActions } from '../../domain/menu'
import { isPassageSelection } from '../../domain/definitions'
import { wordKey, collectForm } from '../../domain/lemmatization'
import type { Word } from '../../domain/models'
import { errorMessage, type WordSource } from '../../domain/models'

export function useMenu(
    words: Ref<Word[] | undefined>,
    capture: (
        range: Range,
        text: string,
    ) => { open: (pos: Range) => void; source: () => Promise<WordSource> | WordSource } | undefined,
    pageAction?: (action: string) => void,
) {
    const notice = ref('')
    let timer: ReturnType<typeof setTimeout> | undefined
    let revision = 0
    const undoId = ref<string>()
    async function undo() {
        const id = undoId.value
        if (!id) return
        undoId.value = undefined
        const current = ++revision
        try {
            await request('undoAddition', id)
            if (current === revision) notice.value = t('undone')
        } catch (reason) {
            if (current === revision) notice.value = errorMessage(reason)
        }
    }
    async function run(action: (typeof selectionActions)[number], expected?: string) {
        const current = ++revision
        undoId.value = undefined
        notice.value = ''
        const selection = window.getSelection()
        const raw = selection?.toString().trim()
        if (
            !selection?.rangeCount ||
            !raw ||
            raw.length > 2000 ||
            (expected && raw.replace(/\s+/g, ' ') !== expected.replace(/\s+/g, ' '))
        )
            return
        const selected = capture(selection.getRangeAt(0), raw)
        if (!selected) return
        if (action === 'lookup') {
            selected.open(selectionAnchor(selection))
            return
        }
        try {
            if (raw.length > 200 || isPassageSelection(raw)) throw new Error(t('shortOnly'))
            const source = await selected.source()
            const forms = readingForms.value
            const hint = forms?.ai
                ? await request('cachedForm', { text: raw, context: source.context }).catch(() => null)
                : null
            if (current !== revision) return
            const key = wordKey(raw)
            const text =
                forms && !words.value?.some((w) => w.key === key)
                    ? collectForm(raw, forms, hint ?? undefined)
                    : raw
            if (action === 'find') {
                const target = wordKey(text)
                const collection =
                    words.value?.find((w) => w.key === target)?.collectionId ??
                    (await request('activeCollection'))
                await browser.tabs.create({
                    url:
                        browser.runtime.getURL('/library.html') +
                        '?q=' +
                        encodeURIComponent(raw) +
                        '#collection/' +
                        collection,
                })
                return
            }
            const result = await request('saveWord', {
                text,
                source: text === raw ? source : { ...source, original: raw },
                state: action === 'add' ? 'learning' : action,
                addOnly: action === 'add',
            })
            if (current === revision) undoId.value = result?.undo
            if (current === revision)
                notice.value = t(result?.existing ? 'alreadySaved' : 'quickSaved', {
                    word: result?.text ?? text,
                })
        } catch (reason) {
            if (current === revision) notice.value = errorMessage(reason)
        } finally {
            if (current === revision) {
                clearTimeout(timer)
                timer = setTimeout(() => {
                    notice.value = ''
                    undoId.value = undefined
                }, 4800)
            }
        }
    }
    function listener(message: unknown) {
        const parsed = menuMessage.safeParse(message)
        if (!parsed.success) return
        const { action, text } = parsed.data
        if (action === 'panelToggle' || action === 'highlightToggle') pageAction?.(action)
        else if (action !== 'siteToggle' && action !== 'openLibrary' && action !== 'find')
            void run(action, text)
    }
    onMounted(() => browser.runtime.onMessage.addListener(listener))
    onBeforeUnmount(() => {
        revision++
        clearTimeout(timer)
        browser.runtime.onMessage.removeListener(listener)
    })
    return { run, notice, undoId, undo }
}
