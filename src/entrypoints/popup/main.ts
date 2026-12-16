import { mountPage } from '../../platform/appearance'
import { createApp } from 'vue'

import App from './App.vue'
import '../../assets/ui.css'
mountPage(
    () => createApp(App).mount('#app'),
    () => 'XGloss',
)
