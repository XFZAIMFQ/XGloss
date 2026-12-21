import lexicon from 'wink-lexicon/src/lexicon.js'
import verbs from 'wink-lexicon/src/irregular-verbs.js'
import { z } from 'zod'
import type { Word } from './models'

export const formSchema = z.object({
    enabled: z.boolean().default(true),
    plural: z.boolean().default(true),
    verb: z.boolean().default(true),
    degree: z.boolean().default(true),
    possessive: z.boolean().default(true),
    smartCase: z.boolean().default(true),
    ai: z.boolean().default(true),
    link: z.boolean().default(true),
})
export type FormOptions = z.infer<typeof formSchema>
export const defaultForms = formSchema.parse({})
export const menuSchema = z.object({
    enabled: z.boolean().default(true),
    add: z.boolean().default(true),
    lookup: z.boolean().default(true),
    known: z.boolean().default(true),
    ignored: z.boolean().default(true),
    find: z.boolean().default(true),
    page: z.boolean().default(false),
})
export const hintSchema = z.object({
    lemma: z.string().regex(/^[A-Za-z]{1,100}$/),
    preserveCase: z.boolean().optional(),
    inflection: z.enum(['plural', 'verb', 'degree', 'possessive', 'none']),
})
export type FormHint = z.infer<typeof hintSchema>
const nouns = new Map(
    Object.entries({
        buses: 'bus',
        algorithms: 'algorithm',
        children: 'child',
        mice: 'mouse',
        feet: 'foot',
        teeth: 'tooth',
        men: 'man',
        women: 'woman',
        people: 'person',
        geese: 'goose',
        phenomena: 'phenomenon',
        criteria: 'criterion',
        indices: 'index',
        analyses: 'analysis',
        knives: 'knife',
        wolves: 'wolf',
        lives: 'life',
        wives: 'wife',
        oxen: 'ox',
    }),
)
const auxiliaries = new Map(
    Object.entries({
        am: 'be',
        is: 'be',
        are: 'be',
        was: 'be',
        were: 'be',
        been: 'be',
        being: 'be',
        has: 'have',
        had: 'have',
        having: 'have',
    }),
)
const ambiguous = new Set(
    'building buildings reading readings saw leaves lives glasses goods customs clothes means better best worse worst found left rose lay lighted meeting meetings interesting learned learning training computing earnings savings arms media data'.split(
        ' ',
    ),
)
const fixed = new Set(
    'could would should might must news physics mathematics economics politics species series business status analysis clothes jeans pants scissors headquarters diabetes statistics software hardware'.split(
        ' ',
    ),
)
const names = new Set(
    'I May March April June July August September October November December January February Monday Tuesday Wednesday Thursday Friday Saturday Sunday English Chinese French German Japanese Italian Spanish Russian Korean China London Apple Microsoft Turkey Polish Java Python Windows Amazon Bill Will Rose Mark Grace Hope Jordan'.split(
        ' ',
    ),
)
const extra = new Set(
    'alpha beta gamma delta important however hello developer mouse phenomenon criterion goose tooth ox'.split(
        ' ',
    ),
)
function tags(w: string) {
    return Object.hasOwn(lexicon, w) ? lexicon[w]! : []
}
function proper(s: string) {
    if (/^[A-Z]{4,}$/.test(s) && (tags(s.toLowerCase()).length || extra.has(s.toLowerCase()))) return false
    return names.has(s) || /^[A-Z]{2,}$|^[a-zA-Z]+[A-Z]/.test(s)
}
export function wordKey(text: string) {
    const s = text.normalize('NFKC').trim().replaceAll('’', "'")
    return /^[a-zA-Z]+$/.test(s) && proper(s) ? s : s.toLowerCase()
}
export function validKey(word: Word) {
    const key = wordKey(word.text)
    return word.key === key || word.key === key.toLowerCase()
}

function stems(w: string) {
    if (w.endsWith('ies')) return [w.slice(0, -3) + 'y', w.slice(0, -1)]
    if (w.endsWith('s')) return [w.slice(0, -1), ...(/(sh|ch|x|ss|z|o)es$/.test(w) ? [w.slice(0, -2)] : [])]
    const base = w.replace(/(ing|ed|er|est)$/, '')
    if (base === w) return []
    return [
        base,
        base + 'e',
        ...(/([^aeiou])\1$/.test(base) ? [base.slice(0, -1)] : []),
        ...(base.endsWith('i') ? [base.slice(0, -1) + 'y'] : []),
    ]
}
function localRoot(w: string, o: FormOptions) {
    if (!o.enabled || fixed.has(w) || ambiguous.has(w)) return w
    const pos = tags(w)
    if (o.verb && auxiliaries.has(w)) return auxiliaries.get(w)!
    if (o.plural && nouns.has(w)) return nouns.get(w)!
    if (o.verb && Object.hasOwn(verbs, w) && !pos.includes('NN') && !pos.includes('VB')) return verbs[w]!
    if (pos.includes('NN') && pos[0] !== 'VBG') return w
    const plural = o.plural && pos.includes('NNS')
    const verb = o.verb && pos.some((p) => ['VBD', 'VBN', 'VBG', 'VBZ'].includes(p))
    const degree =
        o.degree &&
        (pos.some((p) => ['JJR', 'JJS', 'RBR', 'RBS'].includes(p)) || (!pos.length && /(est|ier)$/.test(w)))
    if (!plural && !verb && !degree) return w
    const candidates = stems(w).filter((s) =>
        tags(s).some(
            (p) => (plural && p === 'NN') || (verb && p === 'VB') || (degree && (p === 'JJ' || p === 'RB')),
        ),
    )
    return candidates.length === 1 ? candidates[0]! : w
}
function plausible(w: string, root: string) {
    return (
        stems(w).includes(root) ||
        auxiliaries.get(w) === root ||
        verbs[w] === root ||
        nouns.get(w) === root ||
        (w === 'leaves' && root === 'leaf') ||
        (['better', 'best'].includes(w) && ['good', 'well'].includes(root)) ||
        (['worse', 'worst'].includes(w) && ['bad', 'badly'].includes(root))
    )
}
export function collectForm(text: string, o: FormOptions | undefined = defaultForms, hint?: FormHint) {
    const s = text.trim()
    if (!/^[a-z]+(?:['’]s|s['’])?$/i.test(s) || s.length > 100) return s
    const ai = o.ai && (o.enabled || o.smartCase) ? hint : undefined
    if (ai?.preserveCase) return s
    if (
        proper(s) &&
        !(names.has(s) && s !== 'I' && ai?.preserveCase === false && ai.lemma === s.toLowerCase())
    )
        return s
    const bare = s.replace(/['’]s$|(?<=s)['’]$/i, '')
    const w = bare.toLowerCase()
    if (
        bare !== s &&
        (!o.enabled ||
            !o.possessive ||
            proper(bare) ||
            !tags(w).some((p) => p === 'NN' || p === 'NNS') ||
            [
                'it',
                'he',
                'she',
                'who',
                'that',
                'there',
                'here',
                'let',
                'what',
                'where',
                'how',
                'when',
                'why',
            ].includes(w))
    )
        return s
    let root = localRoot(w, o)
    if (ai) {
        const proposed = ai.lemma.toLowerCase()
        if (ai.inflection === 'none' && proposed === w) root = w
        else if (
            ai.inflection !== 'none' &&
            o.enabled &&
            o[ai.inflection] &&
            plausible(w, proposed) &&
            !fixed.has(w)
        )
            root = proposed
    }
    const ordinary = tags(w).length || extra.has(w) || root !== w || ai?.lemma.toLowerCase() === w
    if (!ordinary) return s
    if (!o.smartCase && s === s.toUpperCase()) return root.toUpperCase()
    if (!o.smartCase && /^[A-Z]/.test(s)) return root[0]!.toUpperCase() + root.slice(1)
    return root
}

export function readingKey(text: string, words: ReadonlyMap<string, Word>, options?: FormOptions) {
    const key = wordKey(text)
    if (words.has(key) || !options?.link || !options.enabled) return key
    return wordKey(collectForm(key, options))
}
