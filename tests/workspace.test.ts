import { describe, it, expect } from 'vitest'
import { pack, unpack } from '../src/services/workspace-archive'
import { historySchema, preferencesSchema, workspaceSchema } from '../src/domain/workspace'
import { zhCN } from '../src/i18n/zh-CN'
import { zhTW } from '../src/i18n/zh-TW'
import { en } from '../src/i18n/en'
import { setLocale, t } from '../src/i18n'

const sample = workspaceSchema.parse({
    format: 'XGloss',
    version: 1,
    createdAt: 1,
    credentials: false,
    vocabulary: { version: 2, collections: [], words: [], encounters: [], activities: [] },
    settings: {
        preferences: { theme: 'dark' },
        translationProviders: {},
        wordbookProfiles: [],
        sites: [],
        clientId: '',
    },
    bookmarks: [{ documentId: 'pdf:test', page: 124 }],
    progress: [{ id: 'pdf:test', page: 124, updatedAt: 9 }],
    history: [],
})
describe('workspace backups', () => {
    it('round trips an unencrypted ZIP and rejects unknown formats', async () => {
        const bytes = await pack(sample, '')
        expect(await unpack(bytes, '')).toEqual(sample)
        await expect(unpack(bytes.slice(0, 30), '')).rejects.toThrow()
        expect(workspaceSchema.safeParse({ ...sample, version: 2 }).success).toBe(false)
    })
    it('requires encryption for credentials, authenticates the password and detects changes', async () => {
        const data = structuredClone(sample)
        data.credentials = true
        data.settings.translationProviders.providers.push({
            id: 'test',
            name: 'service',
            baseUrl: 'https://example.com',
            apiKey: 'fake-test-value',
            model: 'model',
            timeoutMs: 30000,
        })
        expect(workspaceSchema.safeParse({ ...data, credentials: false }).success).toBe(false)
        await expect(pack(data, '')).rejects.toThrow()
        const password = 'fixture-password'
        const bytes = await pack(data, password)
        expect(await unpack(bytes, password)).toEqual(data)
        await expect(unpack(bytes, 'incorrect')).rejects.toThrow()
        bytes[bytes.length - 1] ^= 1
        await expect(unpack(bytes, password)).rejects.toThrow()
    })
    it('rejects invalid history links and broken references', () => {
        const record = {
            id: 'pdf:abc',
            pages: 1,
            title: 'fixture',
            online: true,
            pinned: false,
            updatedAt: 0,
        }
        for (const url of [
            'file:///tmp/a.pdf',
            'javascript:alert(1)',
            'https://example.com/doc?token=x',
            'https://user:password@example.com/test',
        ])
            expect(historySchema.safeParse({ ...record, url }).success).toBe(false)
        expect(historySchema.safeParse({ ...record, url: 'https://example.com/test.pdf' }).success).toBe(true)
        expect(
            workspaceSchema.safeParse({
                ...sample,
                vocabulary: {
                    ...sample.vocabulary,
                    encounters: [
                        { wordKey: 'missing', id: 'test', title: 'test', url: '', context: '', createdAt: 1 },
                    ],
                },
            }).success,
        ).toBe(false)
    })
})
describe('language and appearance', () => {
    it('defaults older backups to paired word forms and preserves the compact preference', async () => {
        expect(sample.settings.preferences.formDisplay).toBe('paired')
        const data = structuredClone(sample)
        data.settings.preferences.formDisplay = 'inline'
        expect((await unpack(await pack(data, ''), '')).settings.preferences.formDisplay).toBe('inline')
        expect(preferencesSchema.safeParse({ formDisplay: 'unknown' }).success).toBe(false)
    })
    it('uses the browser language and preserves the original PDF default', () => {
        expect(preferencesSchema.parse({})).toMatchObject({
            theme: 'auto',
            readerTheme: 'dark',
            language: 'auto',
        })
        setLocale('auto', 'zh-HK')
        expect(t('common.settings')).toBe('設定')
        setLocale('auto', 'en-US')
        expect(t('common.settings')).toBe('Settings')
        setLocale('zh-CN', 'en-US')
        expect(t('common.settings')).toBe('设置')
    })
    it('keeps locale keys and interpolation fields in sync', () => {
        const names = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? []
        for (const dict of [zhTW, en]) {
            expect(Object.keys(dict).sort()).toEqual(Object.keys(zhCN).sort())
            for (const key of Object.keys(zhCN) as (keyof typeof zhCN)[])
                expect(names(dict[key]), key).toEqual(names(zhCN[key]))
        }
    })
})
