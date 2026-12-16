import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { workspaceSchema, type Workspace } from '../domain/workspace'
import { t } from '../i18n'

// Bound the uncompressed payload below Chromium's runtime messaging limit.
export const archiveLimit = 50_000_000
const magic = 'XG01'
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
    const material = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(password),
        'PBKDF2',
        false,
        ['deriveKey'],
    )
    return crypto.subtle.deriveKey(
        { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
        material,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    )
}
export async function pack(data: Workspace, password: string) {
    if ((password || data.credentials) && password.length < 10) throw new Error(t('backup.short'))
    const { settings, vocabulary, bookmarks, progress, history, translations, ...manifest } = data
    const entries: Record<string, Uint8Array> = {}
    let size = 0
    for (const [name, value] of Object.entries({
        manifest,
        settings,
        vocabulary,
        bookmarks,
        progress,
        history,
        translations,
    })) {
        if (!value) continue
        const bytes = strToU8(JSON.stringify(value))
        size += bytes.length
        if (size > archiveLimit) throw new Error(t('library.backupTooLarge'))
        entries[name + '.json'] = bytes
    }
    const zip = new Uint8Array(zipSync(entries, { level: 3 }))
    if (zip.length + 48 > archiveLimit) throw new Error(t('library.backupTooLarge'))
    if (!password) return zip
    const salt = crypto.getRandomValues(new Uint8Array(16)),
        iv = crypto.getRandomValues(new Uint8Array(12))
    const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(password, salt), zip)
    const output = new Uint8Array(body.byteLength + 32)
    output.set(strToU8(magic))
    output.set(salt, 4)
    output.set(iv, 20)
    output.set(new Uint8Array(body), 32)
    return output
}
export async function unpack(bytes: Uint8Array<ArrayBuffer>, password: string): Promise<Workspace> {
    if (bytes.length > archiveLimit) throw new Error(t('library.backupTooLarge'))
    try {
        const encrypted = String.fromCharCode(...bytes.slice(0, 4)) === magic
        const input = encrypted
            ? new Uint8Array(
                  await crypto.subtle.decrypt(
                      { name: 'AES-GCM', iv: bytes.slice(20, 32) },
                      await key(password, bytes.slice(4, 20)),
                      bytes.slice(32),
                  ),
              )
            : bytes
        const names = new Set(
            ['manifest', 'settings', 'vocabulary', 'bookmarks', 'progress', 'history', 'translations'].map(
                (x) => x + '.json',
            ),
        )
        let total = 0
        const files = unzipSync(input, {
            filter(file) {
                total += file.originalSize
                if (!names.delete(file.name) || total > archiveLimit || !file.originalSize) throw Error()
                return true
            },
        })
        const read = (name: string) => JSON.parse(strFromU8(files[name + '.json']!))
        const metadata = read('manifest')
        if (metadata.credentials && !encrypted) throw Error()
        return workspaceSchema.parse({
            ...metadata,
            settings: read('settings'),
            vocabulary: read('vocabulary'),
            progress: read('progress'),
            bookmarks: read('bookmarks'),
            history: read('history'),
            translations: files['translations.json'] ? read('translations') : undefined,
        })
    } catch {
        throw new Error(t('backup.invalid'))
    }
}
