import { computed, provide, type InjectionKey, type Ref, watch } from 'vue'
import { readingForms } from '../../platform/appearance'
import { readingKey } from '../../domain/lemmatization'
import type { Word } from '../../domain/models'
export const readingWords: InjectionKey<Ref<Map<string, Word>>> = Symbol()
export function useReadingWords(words: Ref<Word[] | undefined>, selected: Ref<string>, repaint: () => void) {
    const index = computed(() => new Map(words.value?.map((w) => [w.key, w])))
    provide(readingWords, index)
    watch(readingForms, repaint)
    return computed(() => index.value.get(readingKey(selected.value, index.value, readingForms.value)))
}
