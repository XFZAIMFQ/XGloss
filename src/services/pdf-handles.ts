import { browser } from 'wxt/browser'
import { z } from 'zod'
import { database } from '../data/database'
import { pdfId } from '../domain/workspace'

// FileSystemFileHandle requires structured cloning. Limit this channel to our reader.
export function installHandleChannel() {
    const scope = self as unknown as {
        addEventListener(
            type: 'message',
            listener: (event: MessageEvent & { waitUntil(p: Promise<unknown>): void }) => void,
        ): void
    }
    scope.addEventListener('message', (event) => {
        const source = event.source,
            port = event.ports[0]
        if (
            !port ||
            !source ||
            !('url' in source) ||
            typeof source.url !== 'string' ||
            source.url.split(/[?#]/)[0] !== browser.runtime.getURL('/reader.html')
        )
            return
        const message = z
            .object({
                channel: z.literal('xgloss-file'),
                id: pdfId,
                action: z.enum(['get', 'save']),
                handle: z.unknown().optional(),
            })
            .safeParse(event.data)
        if (!message.success) return
        const { id, action, handle } = message.data
        async function access() {
            const db = await database
            if (action === 'get') return await db.get('handles', id)
            if (!(handle instanceof FileSystemFileHandle)) return
            const tx = db.transaction(['handles', 'history'], 'readwrite')
            if (!(await tx.objectStore('history').get(id))) return
            await tx.objectStore('handles').put(handle, id)
            await tx.done
            return true
        }
        event.waitUntil(
            access()
                .then((value) => port.postMessage(value))
                .catch(() => port.postMessage(null))
                .finally(() => port.close()),
        )
    })
}
