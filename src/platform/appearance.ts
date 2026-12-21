import { computed, shallowRef } from 'vue'
import { browser } from 'wxt/browser'
import { preferencesSchema } from '../domain/workspace'
import { locale, setLocale } from '../i18n'
import { request } from './messages'

export const readingLanguage = shallowRef({ english: false, autoEnglish: false })
export const readingForms = computed(() =>
    readingLanguage.value.english ? appearance.value.forms : undefined,
)
export const appearance = shallowRef(preferencesSchema.parse({}))
const media = matchMedia('(prefers-color-scheme: dark)')
export const darkSystem = shallowRef(media.matches)
export async function watchAppearance(root: HTMLElement, onLanguage?: () => void) {
    let active = true,
        revision = 0
    function apply() {
        const p = appearance.value
        root.dataset.xgTheme = p.theme === 'auto' ? (media.matches ? 'dark' : 'light') : p.theme
        darkSystem.value = media.matches
        root.lang = locale
    }
    async function refresh() {
        const current = ++revision
        const language = await request('readingLanguage').catch(() => readingLanguage.value)
        const state = await request('preferences')
            .then((p) => preferencesSchema.parse(p))
            .catch(() => appearance.value)
        if (!active || current !== revision) return
        const previous = locale
        setLocale(state.language, browser.i18n.getUILanguage())
        readingLanguage.value = language
        appearance.value = state
        apply()
        if (previous !== locale) onLanguage?.()
    }
    function listener(message: unknown) {
        if (
            message &&
            typeof message === 'object' &&
            'event' in message &&
            ['appearanceChanged', 'translationLanguagesChanged', 'activeCollectionChanged'].includes(
                String(message.event),
            )
        )
            void refresh()
    }
    browser.runtime.onMessage.addListener(listener)
    media.addEventListener('change', apply)
    await refresh()
    return () => {
        active = false
        media.removeEventListener('change', apply)
        browser.runtime.onMessage.removeListener(listener)
    }
}
export function mountPage(mount: () => void, title: () => string) {
    const setTitle = () => {
        document.title = title()
    }
    void watchAppearance(document.documentElement, setTitle).then((stop) => {
        setTitle()
        mount()
        window.addEventListener('pagehide', (event) => {
            if (!event.persisted) stop()
        })
    })
}
