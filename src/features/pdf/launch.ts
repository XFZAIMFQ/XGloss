import { browser } from 'wxt/browser'
import { z } from 'zod'
import { t } from '../../i18n'
import type { LocalPdf } from './file-access'

export type DocumentSource = { file: File; handle?: LocalPdf } | { url: string }
const sourceSchema = z.union([
    z.object({
        file: z.instanceof(File),
        handle: z
            .custom<LocalPdf>(
                (v) => typeof FileSystemFileHandle !== 'undefined' && v instanceof FileSystemFileHandle,
            )
            .optional(),
    }),
    z.object({ url: z.url({ protocol: /^https?$/ }) }),
])

// A private, one-shot structured clone keeps large files and signed URLs out of storage and tab URLs.
export async function launchReader(source: DocumentSource) {
    const token = crypto.randomUUID()
    const channel = new BroadcastChannel('pdf-' + token)
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
        const sent = new Promise<void>((resolve, reject) => {
            channel.onmessage = ({ data }) => {
                if (data === 'ready') {
                    try {
                        channel.postMessage(source)
                    } catch (e) {
                        reject(e)
                    }
                } else if (data === 'received') resolve()
            }
            timeout = setTimeout(() => reject(new Error(t('recent.retry'))), 30000)
        })
        await Promise.all([
            sent,
            browser.tabs.create({ url: browser.runtime.getURL('/reader.html') + '?launch=' + token }),
        ])
    } finally {
        clearTimeout(timeout)
        channel.close()
    }
}

export function receiveDocument(token: string, accept: (source: DocumentSource) => void, fail: () => void) {
    const channel = new BroadcastChannel('pdf-' + token)
    function close() {
        clearTimeout(timer)
        channel.close()
    }
    function abort() {
        close()
        fail()
    }
    const timer = setTimeout(abort, 30000)
    channel.onmessageerror = abort
    channel.onmessage = ({ data }) => {
        const parsed = sourceSchema.safeParse(data)
        if (!parsed.success) return abort()
        channel.postMessage('received')
        close()
        accept(parsed.data)
    }
    channel.postMessage('ready')
    return close
}
