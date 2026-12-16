import { mountPage } from '../../platform/appearance'
import { createApp } from 'vue'
import { t } from '../../i18n'
import App from './App.vue'
import 'pdfjs-dist/web/pdf_viewer.css'
import '../../assets/ui.css'
import '../../assets/highlights.css'
import './reader.css'
mountPage(
    () => createApp(App).mount('#app'),
    () => t('common.pageTitle', { title: t('common.pdf') }),
)
