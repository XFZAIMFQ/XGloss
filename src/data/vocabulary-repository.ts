import { t } from '../i18n'
import { database } from './database'
import {
    backupSchema,
    defaultCollectionId,
    deleteCollectionInputSchema,
    savedMeaningSchema,
    vocabularyCollectionSchema,
    type Backup,
    type CollectionLanguage,
    type CollectionWordbook,
    type DeleteCollectionInput,
    type LearningLevel,
    type VocabularyCollection,
    type Word,
    type WordSource,
    type WordState,
} from '../domain/models'
import {
    activeCollectionId,
    defaultCollection,
    sortCollections,
    wordCollectionId,
} from '../domain/collections'
import type { FormChange } from '../domain/organize'
import { collectForm, type FormOptions, wordKey, validKey } from '../domain/lemmatization'

function encounterId(key: string, source: WordSource): string {
    return JSON.stringify([
        key,
        source.documentId ?? source.url,
        source.page ?? 0,
        source.context,
        ...(source.original ? [source.original] : []),
    ])
}

export async function listCollections(): Promise<VocabularyCollection[]> {
    const db = await database
    const tx = db.transaction('collections', 'readwrite')
    const store = tx.store
    const existing = await store.getAll()
    if (!existing.length) {
        const seeded = defaultCollection(Date.now())
        await store.put(seeded)
        await tx.done
        return [seeded]
    }
    await tx.done
    return sortCollections(existing)
}

export async function saveCollection(input: {
    id?: string
    language: CollectionLanguage
    name: string
    description: string
    pinned?: boolean
    wordbook?: CollectionWordbook | null
}): Promise<VocabularyCollection> {
    const db = await database
    const tx = db.transaction('collections', 'readwrite')
    const store = tx.store
    const now = Date.now()
    let record: VocabularyCollection
    if (input.id) {
        const existing =
            (await store.get(input.id)) ??
            (input.id === defaultCollectionId ? defaultCollection(now) : undefined)
        if (!existing) throw new Error(t('library.collectionNotFound'))
        const wordbook = input.wordbook === undefined ? existing.wordbook : (input.wordbook ?? undefined)
        record = vocabularyCollectionSchema.parse({
            ...existing,
            language: input.language,
            name: input.name,
            description: input.description,
            pinned: input.pinned ?? existing.pinned,
            wordbook,
            updatedAt: now,
        })
    } else {
        record = vocabularyCollectionSchema.parse({
            id: crypto.randomUUID(),
            language: input.language,
            name: input.name,
            description: input.description,
            pinned: input.pinned ?? false,
            wordbook: input.wordbook ?? undefined,
            createdAt: now,
            updatedAt: now,
        })
    }
    await store.put(record)
    await tx.done
    return record
}

export async function toggleCollectionPin(id: string): Promise<VocabularyCollection> {
    const db = await database
    const tx = db.transaction('collections', 'readwrite')
    const store = tx.store
    const now = Date.now()
    const existing =
        (await store.get(id)) ?? (id === defaultCollectionId ? defaultCollection(now) : undefined)
    if (!existing) throw new Error(t('library.collectionNotFound'))
    const updated = { ...existing, pinned: !existing.pinned, updatedAt: now }
    await store.put(updated)
    await tx.done
    return updated
}

export async function deleteCollection(rawInput: DeleteCollectionInput): Promise<{
    deletedWords: number
    movedWords: number
    fallbackCollectionId: string
    fallbackLanguage: CollectionLanguage
}> {
    const input = deleteCollectionInputSchema.parse(rawInput)
    const db = await database
    const tx = db.transaction(['collections', 'words', 'encounters', 'activities'], 'readwrite')
    const collectionStore = tx.objectStore('collections')
    const allCollections = await collectionStore.getAll()
    const existing = allCollections.find((item) => item.id === input.id)
    if (!existing) throw new Error(t('library.collectionNotFound'))
    if (allCollections.length <= 1) throw new Error(t('library.cannotDeleteLastCollection'))
    const remaining = sortCollections(allCollections.filter((item) => item.id !== input.id))
    let target = remaining[0]!
    if (input.mode === 'move' && input.targetCollectionId) {
        const chosen = remaining.find((item) => item.id === input.targetCollectionId)
        if (!chosen) throw new Error(t('library.collectionNotFound'))
        target = chosen
    }
    const wordStore = tx.objectStore('words')
    const allWords = await wordStore.getAll()
    const matchingWords = allWords.filter((word) => wordCollectionId(word) === input.id)
    let movedWords = 0
    let deletedWords = 0
    if (input.mode === 'move') {
        for (const word of matchingWords) {
            await wordStore.put({ ...word, collectionId: target.id })
            movedWords++
        }
    } else {
        const removedKeys = new Set(matchingWords.map((word) => word.key))
        for (const key of removedKeys) {
            await wordStore.delete(key)
            deletedWords++
        }
        if (removedKeys.size > 0) {
            const encounterStore = tx.objectStore('encounters')
            let encounterCursor = await encounterStore.openCursor()
            while (encounterCursor) {
                if (removedKeys.has(encounterCursor.value.wordKey)) await encounterCursor.delete()
                encounterCursor = await encounterCursor.continue()
            }
            const activityStore = tx.objectStore('activities')
            let activityCursor = await activityStore.openCursor()
            while (activityCursor) {
                if (removedKeys.has(activityCursor.value.wordKey)) await activityCursor.delete()
                activityCursor = await activityCursor.continue()
            }
        }
    }
    await collectionStore.delete(input.id)
    await tx.done
    return {
        deletedWords,
        movedWords,
        fallbackCollectionId: target.id,
        fallbackLanguage: target.language,
    }
}

export async function loadEncounterMeaning(text: string, source: WordSource) {
    const db = await database
    return (await db.get('encounters', encounterId(wordKey(text), source)))?.meaning
}

export async function saveWord(
    text: string,
    state: WordState,
    source?: WordSource,
    options?: {
        level?: LearningLevel
        addOnly?: boolean
        reviewed?: boolean
        id?: string
        meaning?: string
        collectionId?: string
        defaultCollectionId?: string
    },
) {
    const key = wordKey(text)
    if (!key || key.length > 200) throw new Error(t('backup.length'))
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities', 'collections'], 'readwrite')
    const words = tx.objectStore('words')
    const activities = tx.objectStore('activities')
    const id = options?.id ?? crypto.randomUUID()
    if (await activities.getKey(id)) {
        await tx.done
        return true
    }
    const previous = await words.get(key)
    if (options?.addOnly && previous) {
        state = previous.state
        options = { level: previous.level }
    }
    const now = Date.now()
    const level = state === 'learning' ? (options?.level ?? previous?.level ?? 1) : undefined
    const rating = { state, level }
    const changed = !previous || previous.state !== state || (previous.level ?? 1) !== (level ?? 1)
    const meaning = options?.meaning ?? previous?.meaning
    const collections = await tx.objectStore('collections').getAll()
    const preferredDefault =
        options?.defaultCollectionId && collections.some((item) => item.id === options.defaultCollectionId)
            ? options.defaultCollectionId
            : undefined
    const collectionId =
        options?.collectionId ?? previous?.collectionId ?? preferredDefault ?? activeCollectionId(collections)
    const collectionChanged = options?.collectionId !== undefined && collectionId !== previous?.collectionId
    if (changed || options?.reviewed || meaning !== previous?.meaning || collectionChanged) {
        await words.put({
            key,
            text: previous?.text ?? text.trim(),
            otherMeanings: previous?.otherMeanings,
            ...rating,
            meaning,
            collectionId,
            updatedAt: now,
        })
    }
    if (changed || options?.reviewed) {
        await activities.add({
            id,
            wordKey: key,
            kind: options?.reviewed ? 'reviewed' : previous ? 'rated' : 'added',
            rating,
            createdAt: now,
        })
    }
    if (source) {
        const id = encounterId(key, source)
        const previous = await tx.objectStore('encounters').get(id)
        await tx.objectStore('encounters').put({
            ...source,
            id,
            wordKey: key,
            createdAt: previous?.createdAt ?? now,
            meaning: options?.meaning ?? previous?.meaning,
            textFragment: source.textFragment ?? previous?.textFragment,
        })
    }
    await tx.done
    return !!previous
}

// The worker only issues undo handles for freshly created, unmodified quick additions.
export async function undoAddition(id: string) {
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities'], 'readwrite')
    const activities = tx.objectStore('activities')
    const added = await activities.get(id)
    if (added?.kind !== 'added' || Date.now() - added.createdAt > 8000) return false
    const key = added.wordKey
    const word = await tx.objectStore('words').get(key)
    if (!word || word.updatedAt !== added.createdAt || word.state !== 'learning' || word.level !== 1)
        return false
    const encounters = tx.objectStore('encounters')
    const rows = await encounters.index('wordKey').getAll(key, 2)
    if (rows.length !== 1 || rows[0]!.createdAt !== added.createdAt) return false
    await encounters.delete(rows[0]!.id)
    await activities.delete(id)
    await tx.objectStore('words').delete(key)
    await tx.done
    return true
}

export async function updateWord(input: {
    originalKey: string
    text: string
    meaning?: string
    state: WordState
    level?: LearningLevel
    collectionId?: string
}): Promise<Word> {
    const newKey = wordKey(input.text)
    if (!newKey || newKey.length > 200) throw new Error(t('backup.length'))
    if (input.state !== 'learning' && input.level !== undefined) throw new Error(t('rating.invalidLevel'))
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities'], 'readwrite')
    const words = tx.objectStore('words')
    const previous = await words.get(input.originalKey)
    if (!previous) throw new Error(t('library.wordNotFound'))
    const level = input.state === 'learning' ? (input.level ?? previous.level ?? 1) : undefined
    const meaning =
        input.meaning !== undefined
            ? input.meaning.trim()
                ? savedMeaningSchema.parse(input.meaning)
                : undefined
            : previous.meaning
    const collectionId = input.collectionId ?? previous.collectionId ?? defaultCollectionId
    const now = Date.now()
    const updated: Word = {
        otherMeanings: previous.otherMeanings,
        key: newKey,
        text: input.text.trim(),
        state: input.state,
        level,
        meaning,
        collectionId,
        updatedAt: now,
    }
    if (newKey !== input.originalKey) {
        if (await words.get(newKey)) throw new Error(t('library.duplicateWord'))
        await words.delete(input.originalKey)
        await words.put(updated)
        const encounters = tx.objectStore('encounters')
        const matchedEncounters = await encounters.index('wordKey').getAll(input.originalKey)
        for (const encounter of matchedEncounters) {
            await encounters.delete(encounter.id)
            await encounters.put({ ...encounter, id: encounterId(newKey, encounter), wordKey: newKey })
        }
        let cursor = await tx.objectStore('activities').openCursor()
        while (cursor) {
            if (cursor.value.wordKey === input.originalKey) {
                await cursor.update({ ...cursor.value, wordKey: newKey })
            }
            cursor = await cursor.continue()
        }
    } else {
        await words.put(updated)
    }
    if (previous.state !== input.state || (previous.level ?? 1) !== (level ?? 1)) {
        await tx.objectStore('activities').add({
            id: crypto.randomUUID(),
            wordKey: newKey,
            kind: 'rated',
            rating: { state: input.state, level },
            createdAt: now,
        })
    }
    await tx.done
    return updated
}

export async function deleteWord(key: string): Promise<void> {
    await deleteWords([key])
}

export async function deleteWords(keys: readonly string[]): Promise<number> {
    const keySet = new Set(keys.map((key) => key.trim()).filter(Boolean))
    if (!keySet.size) return 0
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities'], 'readwrite')
    const wordStore = tx.objectStore('words')
    let deleted = 0
    for (const key of keySet) {
        if (await wordStore.getKey(key)) {
            await wordStore.delete(key)
            deleted++
        }
    }
    const encounterStore = tx.objectStore('encounters')
    if (keySet.size <= 25) {
        const index = encounterStore.index('wordKey')
        for (const key of keySet) {
            let cursor = await index.openCursor(key)
            while (cursor) {
                await cursor.delete()
                cursor = await cursor.continue()
            }
        }
    } else {
        let cursor = await encounterStore.openCursor()
        while (cursor) {
            if (keySet.has(cursor.value.wordKey)) await cursor.delete()
            cursor = await cursor.continue()
        }
    }
    let activityCursor = await tx.objectStore('activities').openCursor()
    while (activityCursor) {
        if (keySet.has(activityCursor.value.wordKey)) await activityCursor.delete()
        activityCursor = await activityCursor.continue()
    }
    await tx.done
    return deleted
}

export async function organizeForms(changes: FormChange[], options: FormOptions) {
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities', 'collections'], 'readwrite')
    const words = tx.objectStore('words')
    const encounters = tx.objectStore('encounters')
    const targets = new Set<string>()
    const moved = new Map<string, string>()
    const originals = new Map<string, Word>()
    const sources = new Set(changes.map((c) => c.from.key))
    const fail = () => {
        throw new Error(t('staleForms'))
    }
    try {
        for (const { from, existing, text } of changes) {
            const key = wordKey(text)
            const book = wordCollectionId(from)
            const current = await words.get(from.key)
            const previous = key === from.key ? undefined : await words.get(key)
            if (
                sources.size !== changes.length ||
                targets.has(key) ||
                (key !== from.key && sources.has(key)) ||
                !current ||
                current.updatedAt !== from.updatedAt ||
                current.text !== from.text ||
                wordCollectionId(current) !== book ||
                (await tx.objectStore('collections').get(book))?.language !== 'en' ||
                collectForm(current.text, options) !== text ||
                previous?.updatedAt !== existing?.updatedAt ||
                previous?.key !== existing?.key ||
                (previous && wordCollectionId(previous) !== book)
            )
                throw new Error(t('staleForms'))
            targets.add(key)
            originals.set(from.key, current)
            const main = previous ?? current
            const meaning = main.meaning ?? current.meaning
            const others = [
                ...new Set(
                    [...(main.otherMeanings ?? []), ...(current.otherMeanings ?? []), current.meaning].filter(
                        (m): m is string => !!m && m !== meaning,
                    ),
                ),
            ]
            if (others.length > 200) fail()
            if (from.key !== key) {
                await words.delete(from.key)
                moved.set(from.key, key)
            }
            await words.put({
                ...main,
                text: previous?.text ?? text,
                key,
                meaning,
                otherMeanings: others.length ? others : undefined,
                updatedAt: Date.now(),
            })
        }
        for (const [old, word] of originals) {
            const key = moved.get(old) ?? old
            for (const item of await encounters.index('wordKey').getAll(old)) {
                const next = { ...item, original: item.original ?? word.text, wordKey: key }
                const id = encounterId(key, next)
                if (id !== item.id) {
                    await encounters.delete(item.id)
                    next.id = (await encounters.getKey(id)) ? crypto.randomUUID() : id
                }
                await encounters.put(next)
            }
        }
        if (moved.size) {
            let cursor = await tx.objectStore('activities').openCursor()
            while (cursor) {
                const wordKey = moved.get(cursor.value.wordKey)
                if (wordKey) await cursor.update({ ...cursor.value, wordKey })
                cursor = await cursor.continue()
            }
        }
        await tx.done
    } catch (error) {
        try {
            tx.abort()
        } catch {
            /* Already aborted by IndexedDB. */
        }
        await tx.done.catch(() => undefined)
        throw error
    }
}

export async function exportVocabulary(): Promise<Extract<Backup, { version: 2 }>> {
    const collections = await listCollections()
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities'])
    return {
        version: 2,
        collections,
        words: await tx.objectStore('words').getAll(),
        encounters: await tx.objectStore('encounters').getAll(),
        activities: await tx.objectStore('activities').getAll(),
    }
}

export async function importVocabulary(input: unknown): Promise<number> {
    const backup = backupSchema.parse(input)
    const keys = new Set(backup.words.map((word) => word.key))
    if (backup.words.some((word) => !validKey(word))) {
        throw new Error(t('backup.invalidKey'))
    }
    if (backup.encounters.some((encounter) => !keys.has(encounter.wordKey))) {
        throw new Error(t('backup.missingEncounterWord'))
    }
    const activities = backup.version === 2 ? backup.activities : []
    if (activities.some((activity) => !keys.has(activity.wordKey))) {
        throw new Error(t('backup.missingActivityWord'))
    }
    const db = await database
    const tx = db.transaction(['words', 'encounters', 'activities', 'collections'], 'readwrite')
    if (backup.version === 2 && backup.collections?.length) {
        const collectionStore = tx.objectStore('collections')
        for (const collection of backup.collections) {
            const existing = await collectionStore.get(collection.id)
            if (!existing || collection.updatedAt > existing.updatedAt) await collectionStore.put(collection)
        }
    }
    for (const word of backup.words) {
        const existing = await tx.objectStore('words').get(word.key)
        if (!existing || word.updatedAt > existing.updatedAt) {
            await tx.objectStore('words').put({
                ...word,
                meaning: word.meaning ?? existing?.meaning,
                collectionId: word.collectionId ?? existing?.collectionId,
            })
        }
    }
    for (const encounter of backup.encounters) {
        const store = tx.objectStore('encounters')
        const existing =
            encounter.meaning === undefined || encounter.textFragment === undefined
                ? await store.get(encounter.id)
                : undefined
        await store.put({
            ...encounter,
            meaning: encounter.meaning ?? existing?.meaning,
            textFragment: encounter.textFragment ?? existing?.textFragment,
        })
    }
    const store = tx.objectStore('activities')
    for (const activity of activities) {
        if (!(await store.getKey(activity.id))) await store.add(activity)
    }
    await tx.done
    return backup.words.length
}
