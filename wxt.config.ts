import { t } from './src/i18n'
import { defineConfig } from 'wxt'
import { pdfTextWorker } from './scripts/pdf-text-worker'

export default defineConfig({
    srcDir: 'src',
    modules: ['@wxt-dev/module-vue'],
    hooks: {
        async 'build:publicAssets'(_, files) {
            files.push({ relativeDest: 'pdf/worker.mjs', contents: await pdfTextWorker() })
        },
    },
    manifest: {
        name: 'XGloss',
        description: t('extension.description'),
        icons: {
            16: 'icon/16.png',
            32: 'icon/32.png',
            48: 'icon/48.png',
            128: 'icon/128.png',
        },
        permissions: ['storage', 'activeTab', 'scripting', 'contextMenus', 'identity'],
        optional_host_permissions: ['https://*/*', 'http://*/*'],
        action: {
            default_title: 'XGloss',
            default_icon: {
                16: 'icon/16.png',
                32: 'icon/32.png',
                48: 'icon/48.png',
                128: 'icon/128.png',
            },
        },
        content_security_policy: {
            extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
        },
    },
})
