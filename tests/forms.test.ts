import { describe, expect, it } from 'vitest'
import { collectForm, defaultForms, readingKey, wordKey } from '../src/domain/lemmatization'
import { groupForms, calculateCoverage, countTokens, tokenize } from '../src/domain/vocabulary'
import { translationResultSchema, type Word } from '../src/domain/models'

describe('English collection', () => {
    it.each(
        Object.entries({
            Ways: 'way',
            ways: 'way',
            countries: 'country',
            boxes: 'box',
            children: 'child',
            feet: 'foot',
            mice: 'mouse',
            phenomena: 'phenomenon',
            ran: 'run',
            running: 'run',
            went: 'go',
            gone: 'go',
            goes: 'go',
            works: 'work',
            worked: 'work',
            studied: 'study',
            written: 'write',
            built: 'build',
            was: 'be',
            were: 'be',
            has: 'have',
            had: 'have',
            faster: 'fast',
            fastest: 'fast',
            easier: 'easy',
            happiest: 'happy',
            bigger: 'big',
            'student’s': 'student',
            "teachers'": 'teacher',
            However: 'however',
        }),
    )('%s → %s', (text, expected) => expect(collectForm(text)).toBe(expected))
    it.each(
        "news physics series species goods customs glasses clothes building reading saw leaves better interesting happiness development useful unhappy quickly don't it's English China Monday January London Microsoft OpenAI GitHub NASA CPU I US Apple May March Polish Turkey CMake GPIO STM32 FreeRTOS"
            .split(' ')
            .concat(['in other words', 'United States', 'looking forward to']),
    )('preserves %s', (text) => expect(collectForm(text)).toBe(text))
    it('respects local controls and guards contextual hints', () => {
        expect(collectForm('Ways', { ...defaultForms, enabled: false })).toBe('ways')
        expect(collectForm('Ways', { ...defaultForms, smartCase: false })).toBe('Way')
        expect(collectForm('WAYS', { ...defaultForms, enabled: false, smartCase: false })).toBe('WAYS')
        expect(collectForm('ways', { ...defaultForms, plural: false })).toBe('ways')
        expect(collectForm('went', { ...defaultForms, verb: false })).toBe('went')
        expect(collectForm('faster', { ...defaultForms, degree: false })).toBe('faster')
        expect(collectForm('saw', defaultForms, { lemma: 'see', inflection: 'verb' })).toBe('see')
        expect(collectForm('saw', { ...defaultForms, ai: false }, { lemma: 'see', inflection: 'verb' })).toBe(
            'saw',
        )
        expect(collectForm('building', defaultForms, { lemma: 'build', inflection: 'verb' })).toBe('build')
        expect(collectForm('ways', defaultForms, { lemma: 'unrelated', inflection: 'plural' })).toBe('way')
        expect(
            translationResultSchema.parse({
                kind: 'meanings',
                meanings: [{ text: 'test' }],
                form: { lemma: 3 },
            }),
        ).toMatchObject({ kind: 'meanings' })
    })
    it('resolves exact entries before aliases, grouping only reliable forms', () => {
        const run: Word = { key: 'run', text: 'run', state: 'known', updatedAt: 1 }
        const words = new Map([['run', run]])
        const counts = countTokens(tokenize('run ran running ways way building build US us'))
        const grouped = groupForms(counts, words, defaultForms)
        expect(grouped.get('run')).toBe(3)
        expect(grouped.get('ways')).toBe(2)
        expect(grouped.size).toBe(6)
        expect(calculateCoverage(grouped, [run]).known).toBe(3)
        expect(wordKey('US')).not.toBe(wordKey('us'))
        expect(readingKey('ran', words, { ...defaultForms, link: false })).toBe('ran')
        words.set('ran', { ...run, key: 'ran', text: 'ran', state: 'learning' })
        expect(readingKey('ran', words, defaultForms)).toBe('ran')
    })
})
