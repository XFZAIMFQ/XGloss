import { database } from './database'
import { recentFirst, type RecentPdf, type viewSchema } from '../domain/workspace'
import type { z } from 'zod'

export async function listHistory() {
    const db = await database
    const tx = db.transaction(['history', 'progress'])
    const entries = await tx.objectStore('history').getAll()
    return Promise.all(
        entries.sort(recentFirst).map(async (row) => ({
            ...row,
            page: (await tx.objectStore('progress').get(row.id))?.page ?? 1,
        })),
    )
}
export async function rememberPdf(row: RecentPdf) {
    const db = await database
    const tx = db.transaction(['history', 'handles'], 'readwrite')
    const store = tx.objectStore('history')
    const old = await store.get(row.id)
    await store.put({
        ...row,
        updatedAt: Date.now(),
        pinned: old?.pinned ?? false,
        cover: row.cover ?? old?.cover,
    })
    const sorted = (await store.getAll()).sort(recentFirst)
    for (const item of sorted.slice(50)) {
        await store.delete(item.id)
        await tx.objectStore('handles').delete(item.id)
    }
    await tx.done
}
export async function updateView(id: string, view: z.infer<typeof viewSchema>) {
    const tx = (await database).transaction('history', 'readwrite')
    const row = await tx.store.get(id)
    if (row) await tx.store.put({ ...row, view })
    await tx.done
}
export async function editHistory(action: 'pin' | 'remove' | 'clear', id?: string) {
    const tx = (await database).transaction(['history', 'handles'], 'readwrite')
    const store = tx.objectStore('history')
    if (action === 'clear') {
        await store.clear()
        await tx.objectStore('handles').clear()
    } else if (id && action === 'remove') {
        await store.delete(id)
        await tx.objectStore('handles').delete(id)
    } else if (id) {
        const old = await store.get(id)
        if (old) await store.put({ ...old, pinned: !old.pinned })
    }
    await tx.done
}
