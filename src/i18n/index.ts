import { zhCN } from './zh-CN'

import { en } from './en'
import { zhTW } from './zh-TW'
import { shallowRef } from 'vue'
const catalogs = { 'zh-CN': zhCN, 'zh-TW': zhTW, en }
export let locale: keyof typeof catalogs = 'zh-CN'
const messages = shallowRef<Readonly<Record<keyof typeof zhCN, string>>>(zhCN)
export function setLocale(language: string, browserLanguage: string) {
    const code = language === 'auto' ? browserLanguage : language
    locale = /^zh[-_](TW|HK|MO|Hant)/i.test(code) ? 'zh-TW' : /^zh/i.test(code) ? 'zh-CN' : 'en'
    messages.value = catalogs[locale]
}

type MessageKey = keyof typeof zhCN
type Placeholders<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
    ? Name | Placeholders<Rest>
    : never

export function t<Key extends MessageKey>(
    key: Key,
    ...[values]: Placeholders<(typeof zhCN)[Key]> extends never
        ? []
        : [Record<Placeholders<(typeof zhCN)[Key]>, string | number>]
): string {
    const fields: Readonly<Record<string, string | number>> = values ?? {}
    return messages.value[key].replace(/\{(\w+)\}/g, (match, name: string) => String(fields[name] ?? match))
}
