import { z } from 'zod'
export const selectionActions = ['add', 'lookup', 'known', 'ignored', 'find'] as const
export const pageActions = ['openLibrary', 'panelToggle', 'highlightToggle', 'siteToggle'] as const
export const menuMessage = z.object({
    event: z.literal('readingMenu'),
    action: z.enum([...selectionActions, ...pageActions]),
    text: z.string().max(2000),
})
