import { installHandleChannel } from '../services/pdf-handles'
import { preferences } from '../data/workspace'
import { setLocale, t } from '../i18n'
import { browser } from 'wxt/browser'
import { defineBackground } from 'wxt/utils/define-background'
import { webHostname } from '../platform/web-site'
import { registerMenus } from '../services/menus'
import { loadSiteReading, saveSiteReading, loadActiveCollectionId } from '../data/settings'
import { database } from '../data/database'
import { listCollections } from '../data/vocabulary-repository'
import { activeCollectionId, wordCollectionId } from '../domain/collections'
import { wordKey, collectForm } from '../domain/lemmatization'
import { notifyChanged, handleMessage } from '../services/background-handler'

export default defineBackground(() => {
    installHandleChannel()
    const storageReady = Promise.all([
        browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
        browser.storage.sync?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => undefined),
    ]).then(async () => setLocale((await preferences()).language, browser.i18n.getUILanguage()))
    browser.runtime.onMessage.addListener((message, sender, respond) => {
        if (message?.channel !== 'xgloss') return
        void storageReady
            .then(() => handleMessage(message, sender))
            .then(respond)
            .catch(() => respond({ ok: false, error: t('background.storageFailure') }))
        return true
    })
    browser.runtime.onInstalled.addListener(async () => {
        await storageReady
        await registerMenus(await preferences())
    })
    browser.contextMenus.onClicked.addListener(async (info, tab) => {
        await storageReady
        const id = tab?.id
        if (id !== undefined && info.menuItemId !== 'xgloss-reader') {
            const action = info.menuItemId
            const text = info.selectionText?.trim() ?? ''
            if (action === 'openLibrary' || action === 'find') {
                if (info.editable || text.length > 200) return
                const collections = await listCollections()
                const active = await loadActiveCollectionId()
                const target = collections.some((c) => c.id === active)
                    ? active!
                    : activeCollectionId(collections)
                const forms = (await preferences()).forms
                const db = await database
                const existing =
                    text &&
                    ((await db.get('words', wordKey(text))) ??
                        (await db.get('words', wordKey(collectForm(text, forms)))))
                const collection = existing ? wordCollectionId(existing) : target
                await browser.tabs.create({
                    url:
                        browser.runtime.getURL('/library.html') +
                        (action === 'find'
                            ? '?q=' + encodeURIComponent(text) + '#collection/' + collection
                            : ''),
                })
                return
            }
            if (action === 'siteToggle') {
                const site = webHostname(tab?.url ?? '')
                if (site) {
                    const { analysis } = await loadSiteReading(site)
                    await saveSiteReading(site, !analysis)
                    await notifyChanged({ event: 'siteReadingChanged', site })
                }
                return
            }
            if (!info.editable)
                await browser.tabs
                    .sendMessage(
                        id,
                        { event: 'readingMenu', action, text: text.slice(0, 2000) },
                        { frameId: 0 },
                    )
                    .catch(() => undefined)
            return
        }
        if (info.menuItemId === 'xgloss-reader' && info.linkUrl) {
            void browser.tabs.create({
                url: browser.runtime.getURL('/reader.html') + '?url=' + encodeURIComponent(info.linkUrl),
            })
        }
    })
    browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
        if (changeInfo.url && webHostname(changeInfo.url)) {
            void browser.tabs
                .sendMessage(tabId, { event: 'pageNavigationChanged', url: changeInfo.url }, { frameId: 0 })
                .catch(() => undefined)
        }
    })
})
