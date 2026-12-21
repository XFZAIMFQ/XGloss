import { z } from 'zod'
import { wordSchema, type Word } from './models'
import { collectForm, wordKey, type FormOptions } from './lemmatization'
import { wordCollectionId } from './collections'

export const changeSchema = z.object({
    from: wordSchema,
    text: z.string().trim().min(1).max(200),
    existing: wordSchema.optional(),
})
export type FormChange = z.infer<typeof changeSchema>

// At most one change per destination in one preview. A later pass can then show
// the actual rating of a newly created headword before suggesting a merge.
export function proposeChanges(words: Word[], collection: string, options: FormOptions) {
    const index = new Map(words.map((w) => [w.key, w]))
    const targets = new Set<string>()
    const changes: FormChange[] = []
    for (const from of words) {
        if (wordCollectionId(from) !== collection) continue
        const text = collectForm(from.text, options)
        const key = wordKey(text)
        if ((from.text === text && from.key === key) || targets.has(key)) continue
        const existing = from.key !== key ? index.get(key) : undefined
        if (existing && collectForm(existing.text, options) !== existing.text) continue
        changes.push({ from, text, existing })
        targets.add(key)
        if (changes.length === 200) break
    }
    return changes
}
