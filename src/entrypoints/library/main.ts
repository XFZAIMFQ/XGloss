import { mountPage } from '../../platform/appearance'
import { createApp } from 'vue'
import { t } from '../../i18n'
import App from './App.vue'
import '../../assets/ui.css'
import '../../assets/learning.css'
import '../../assets/workspace.css'
mountPage(
    () => createApp(App).mount('#app'),
    () => t('common.pageTitle', { title: t('common.localLibrary') }),
)
