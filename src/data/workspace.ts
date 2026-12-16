import { browser } from 'wxt/browser'
import { database } from './database'
import { listCollections } from './vocabulary-repository'
import { loadGoogleSyncConfig, loadTranslationProviders, loadWordbookProfiles } from './settings'
import {
    configSchema,
    preferencesSchema,
    recentFirst,
    workspaceSchema,
    type Workspace,
    type BackupConfig,
} from '../domain/workspace'
import { t } from '../i18n'

export async function preferences() {
    return preferencesSchema.parse((await browser.storage.local.get('preferences')).preferences ?? {})
}
const tables = [
    'collections',
    'words',
    'encounters',
    'activities',
    'bookmarks',
    'progress',
    'history',
    'translations',
] as const
const preferenceKeys = [
    'preferences',
    'definitionMode',
    'sourceLanguage',
    'activeCollectionId',
    'webAnalysisScope',
    'selectionTrigger',
    'spotlightEnabled',
    'recallCandidateMeanings',
    'readingPanelPositions',
] as const

async function config(credentials: boolean) {
    const [local, translationProviders, wordbookProfiles, google] = await Promise.all([
        browser.storage.local.get(null),
        loadTranslationProviders(),
        loadWordbookProfiles(),
        loadGoogleSyncConfig(),
    ])
    if (!credentials) {
        for (const p of translationProviders.providers) {
            p.apiKey = ''
            if (URL.canParse(p.baseUrl)) {
                const u = new URL(p.baseUrl)
                u.username = u.password = u.search = u.hash = ''
                if (new URL(p.baseUrl).href !== u.href) p.baseUrl = u.href
            }
        }
        for (const p of wordbookProfiles) p.token = ''
    }
    return configSchema.parse({
        ...local,
        preferences: local.preferences ?? {},
        translationProviders,
        wordbookProfiles,
        clientId: google.clientId,
        sites: Object.keys(local)
            .filter((k) => k.startsWith('analysis:') && local[k] === false)
            .map((k) => k.slice(9)),
    })
}
export async function snapshot(credentials: boolean, withCache: boolean): Promise<Workspace> {
    await listCollections()
    const settings = await config(credentials)
    const tx = (await database).transaction([...tables])
    const [collections, words, encounters, activities, bookmarks, progress, history, translations] =
        await Promise.all([
            tx.objectStore('collections').getAll(),
            tx.objectStore('words').getAll(),
            tx.objectStore('encounters').getAll(),
            tx.objectStore('activities').getAll(),
            tx.objectStore('bookmarks').getAll(),
            tx.objectStore('progress').getAll(),
            tx.objectStore('history').getAll(),
            withCache ? tx.objectStore('translations').getAll() : undefined,
        ])
    await tx.done
    return workspaceSchema.parse({
        format: 'XGloss',
        version: 1,
        appVersion: browser.runtime.getManifest().version,
        createdAt: Date.now(),
        credentials,
        settings,
        vocabulary: { version: 2, collections, words, encounters, activities },
        bookmarks,
        progress,
        history,
        translations,
    })
}

function combine<T extends { id: string }>(local: T[], incoming: T[]) {
    const map = new Map(incoming.map((x) => [x.id, x]))
    for (const item of local) map.set(item.id, item)
    return [...map.values()]
}
function restoreConfig(local: BackupConfig, incoming: BackupConfig, replace: boolean) {
    const next = structuredClone(incoming)
    const a = local.translationProviders,
        b = next.translationProviders
    // Never assign an existing credential to a different imported endpoint.
    for (const p of b.providers) {
        const old = a.providers.find((x) => x.id === p.id && x.baseUrl === p.baseUrl)
        if (!p.apiKey && old) p.apiKey = old.apiKey
    }
    for (const p of next.wordbookProfiles) {
        const old = local.wordbookProfiles.find(
            (x) => x.id === p.id && x.type === p.type && x.name === p.name,
        )
        if (!p.token && old) p.token = old.token
    }
    if (replace) return next
    return configSchema.parse({
        ...next,
        ...local,
        clientId: local.clientId || next.clientId,
        sites: [...new Set([...local.sites, ...next.sites])],
        readingPanelPositions: { ...next.readingPanelPositions, ...local.readingPanelPositions },
        translationProviders: {
            ...(a.providers.length ? a : b),
            providers: combine(a.providers, b.providers),
        },
        wordbookProfiles: combine(local.wordbookProfiles, next.wordbookProfiles),
    })
}
async function writeConfig(value: BackupConfig) {
    const area = browser.storage.local
    const { sites, clientId, ...settings } = value
    const google = (await area.get('googleSync')).googleSync as { clientId?: string } | undefined
    const data: Record<string, unknown> = { ...settings }
    if (clientId !== google?.clientId) data.googleSync = { clientId }
    for (const site of sites) data['analysis:' + site] = false
    const remove = Object.keys(await area.get(null)).filter(
        (k) =>
            (k === 'translation' || k.startsWith('analysis:') || preferenceKeys.some((key) => key === k)) &&
            data[k] === undefined,
    )
    await area.set(data)
    if (remove.length) await area.remove(remove)
    if (clientId !== google?.clientId && browser.storage.sync) {
        if (clientId) await browser.storage.sync.set({ googleSyncClientId: clientId })
        else await browser.storage.sync.remove('googleSyncClientId')
    }
}
async function writeTables(data: Workspace, replace: boolean) {
    const db = await database
    const tx = db.transaction([...tables, 'handles'], 'readwrite')
    try {
        if (replace)
            for (const table of tables)
                if (table !== 'translations' || data.translations) await tx.objectStore(table).clear()
        const v = data.vocabulary
        for (const table of ['collections', 'words', 'progress', 'history'] as const) {
            const store = tx.objectStore(table)
            for (const item of table === 'progress' || table === 'history' ? data[table] : v[table]) {
                const id = 'key' in item ? item.key : item.id
                const prior = replace ? undefined : await store.get(id)
                if (!prior || prior.updatedAt < item.updatedAt) await store.put(item)
            }
        }
        for (const table of ['activities', 'encounters'] as const) {
            const store = tx.objectStore(table)
            for (const row of v[table]) if (replace || !(await store.getKey(row.id))) await store.put(row)
        }
        for (const row of data.bookmarks) await tx.objectStore('bookmarks').put(row)
        for (const row of data.translations ?? []) await tx.objectStore('translations').put(row)
        const history = (await tx.objectStore('history').getAll()).sort(recentFirst)
        const keep = new Set(history.slice(0, 50).map((h) => h.id))
        for (const h of history.slice(50)) await tx.objectStore('history').delete(h.id)
        for (const key of await tx.objectStore('handles').getAllKeys())
            if (!keep.has(key)) await tx.objectStore('handles').delete(key)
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
export async function restore(data: Workspace, replace: boolean) {
    const previous = await config(true)
    const next = restoreConfig(previous, data.settings, replace)
    const local = await browser.storage.local.get(null)
    if (!replace && !local.preferences) next.preferences = data.settings.preferences
    const sync = await browser.storage.sync?.get('googleSyncClientId')
    try {
        await writeConfig(next)
        await writeTables(data, replace)
    } catch (error) {
        try {
            const added = Object.keys(await browser.storage.local.get(null)).filter((k) => !(k in local))
            if (added.length) await browser.storage.local.remove(added)
            await browser.storage.local.set(local)
            if (sync?.googleSyncClientId) await browser.storage.sync.set(sync)
            else await browser.storage.sync?.remove('googleSyncClientId')
        } catch {
            throw new Error(t('backup.rollback'))
        }
        throw error
    }
}
