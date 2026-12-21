import { browser } from 'wxt/browser'
import { pageActions, selectionActions } from '../domain/menu'
import type { Preferences } from '../domain/workspace'
import { t } from '../i18n'

export async function registerMenus({ menu }: Preferences) {
    await browser.contextMenus.removeAll()
    browser.contextMenus.create({
        id: 'xgloss-reader',
        title: t('background.openPdf'),
        contexts: ['link'],
        targetUrlPatterns: ['*://*/*.pdf', '*://*/*.pdf?*'],
    })
    if (!menu.enabled) return
    const documentUrlPatterns = ['http://*/*', 'https://*/*']
    for (const action of selectionActions) {
        if (menu[action])
            browser.contextMenus.create({
                id: action,
                title: t(action),
                contexts: ['selection'],
                documentUrlPatterns,
            })
    }
    if (menu.page)
        for (const action of pageActions)
            browser.contextMenus.create({
                id: action,
                title: t(action),
                contexts: ['page'],
                documentUrlPatterns,
            })
}
