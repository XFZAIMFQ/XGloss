import { z } from 'zod'
import {
    backupSchema,
    definitionModeSchema,
    pdfBookmarkSchema,
    readingPanelPositionSchema,
    selectionTriggerSchema,
    sourceLanguageSchema,
    translationProvidersStateSchema,
    translationResultSchema,
    webAnalysisScopeSchema,
    wordbookProfileSchema,
} from './models'
import { validKey, formSchema, menuSchema } from './lemmatization'

export const preferencesSchema = z.object({
    formDisplay: z.enum(['paired', 'inline']).default('paired'),
    forms: formSchema.prefault({}),
    menu: menuSchema.prefault({}),
    language: z.enum(['auto', 'zh-CN', 'zh-TW', 'en']).default('auto'),
    theme: z.enum(['auto', 'light', 'dark']).default('auto'),
    readerTheme: z.enum(['auto', 'light', 'dark']).default('dark'),
    remember: z.boolean().default(true),
    resume: z.boolean().default(true),
    layout: z.enum(['auto', 'single', 'double']).default('auto'),
})
export type Preferences = z.infer<typeof preferencesSchema>
export const pdfId = z.string().regex(/^pdf:[a-z0-9-]{1,496}$/i)
export const viewSchema = z.object({
    spread: z.boolean(),
    continuous: z.boolean(),
    sidebarOpen: z.boolean(),
    scale: z.union([
        z.enum(['page-width', 'page-fit']),
        z
            .string()
            .regex(/^\d(\.\d{1,2})?$/)
            .refine((s) => Number(s) >= 0.1 && Number(s) <= 5),
    ]),
})
export const historySchema = z.object({
    id: pdfId,
    title: z.string().min(1).max(1000),
    url: z
        .string()
        .max(8000)
        .refine((value) => {
            if (!value) return true
            if (!URL.canParse(value)) return false
            const u = new URL(value)
            return (
                ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password && !u.search && !u.hash
            )
        }),
    online: z.boolean(),
    pages: z.number().int().positive(),
    updatedAt: z.number().finite(),
    pinned: z.boolean(),
    view: viewSchema.optional(),
    cover: z
        .string()
        .max(30000)
        .regex(/^data:image\/jpeg;base64,[a-z0-9+/=]+$/i)
        .optional(),
})
export type RecentPdf = z.infer<typeof historySchema>
export function recentFirst(a: RecentPdf, b: RecentPdf) {
    return Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt
}
export const progressSchema = z.object({
    id: z.string().min(1).max(500),
    page: z.number().int().positive(),
    updatedAt: z.number().finite(),
})
const cache = z.object({ key: z.string().max(500), createdAt: z.number().finite() })
export const configSchema = z.object({
    preferences: preferencesSchema,
    translationProviders: translationProvidersStateSchema,
    wordbookProfiles: z.array(wordbookProfileSchema.extend({ token: z.string().max(4000) })).max(50),
    clientId: z.string().max(300),
    sites: z.array(z.string().regex(/^[^/\\\s]{1,300}$/)).max(50000),
    definitionMode: definitionModeSchema.optional(),
    sourceLanguage: sourceLanguageSchema.optional(),
    activeCollectionId: z.string().max(100).optional(),
    webAnalysisScope: webAnalysisScopeSchema.optional(),
    selectionTrigger: selectionTriggerSchema.optional(),
    spotlightEnabled: z.boolean().optional(),
    recallCandidateMeanings: z.boolean().optional(),
    readingPanelPositions: z.record(z.string(), readingPanelPositionSchema).optional(),
})
export const workspaceSchema = z
    .object({
        format: z.literal('XGloss'),
        version: z.literal(1),
        appVersion: z.string().max(60).optional(),
        createdAt: z.number().finite(),
        credentials: z.boolean(),
        vocabulary: backupSchema.options[1].required({ collections: true }),
        settings: configSchema,
        progress: z.array(progressSchema).max(100000),
        bookmarks: z.array(pdfBookmarkSchema).max(500000),
        history: z.array(historySchema).max(50),
        translations: z
            .array(
                z.union([
                    cache.extend({ result: translationResultSchema }),
                    cache.extend({ text: z.string().max(8000) }),
                ]),
            )
            .max(200000)
            .optional(),
    })
    .refine(({ vocabulary: v, credentials, settings: s }) => {
        const keys = new Set(v.words.map((w) => w.key))
        return (
            keys.size === v.words.length &&
            v.words.every(validKey) &&
            v.encounters.every((e) => keys.has(e.wordKey)) &&
            v.activities.every((a) => keys.has(a.wordKey)) &&
            (credentials ||
                (!s.translationProviders.providers.some((p) => p.apiKey) &&
                    !s.wordbookProfiles.some((p) => p.token)))
        )
    })
export type Workspace = z.infer<typeof workspaceSchema>
export type BackupConfig = z.infer<typeof configSchema>
