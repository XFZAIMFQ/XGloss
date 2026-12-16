<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { t, locale } from '../../i18n'
import { request } from '../../platform/messages'
import { errorMessage } from '../../domain/models'
import type { Workspace } from '../../domain/workspace'
import { archiveLimit, pack, unpack } from '../../services/workspace-archive'
import { Download, Upload } from '@lucide/vue'

const password = ref(''),
    unlock = ref(''),
    safety = ref(''),
    cache = ref(false),
    credentials = ref(false),
    busy = ref(false),
    replace = ref(false)
const downloaded = ref(false)
const picker = ref<HTMLInputElement>()
const file = shallowRef<File>(),
    preview = shallowRef<Workspace>(),
    status = ref(''),
    error = ref('')
async function run(task: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    error.value = status.value = ''
    try {
        await task()
    } catch (e) {
        error.value = errorMessage(e)
    } finally {
        busy.value = false
    }
}
async function download(before = false) {
    const pass = before ? safety.value : password.value
    const secrets = before || credentials.value
    if ((secrets || pass) && pass.length < 10) throw new Error(t('backup.short'))
    const data = await request('snapshot', {
        credentials: secrets,
        cache: before ? !!preview.value?.translations : cache.value,
    })
    const bytes = await pack(data, pass)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
    link.download =
        'XGloss-' +
        (before ? 'Before-Restore' : 'Backup') +
        '-' +
        new Date().toISOString().replace(/[:.]/g, '-') +
        '.xgloss'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    if (before) downloaded.value = true
    status.value = t('backup.saved')
    password.value = ''
}
function choose(e: Event) {
    file.value = (e.target as HTMLInputElement).files?.[0]
    preview.value = undefined
    error.value = status.value = ''
    downloaded.value = false
    replace.value = false
}
async function inspect() {
    const selected = file.value
    if (!selected) return
    preview.value = undefined
    if (selected.size > archiveLimit) throw new Error(t('library.backupTooLarge'))
    preview.value = await unpack(new Uint8Array(await selected.arrayBuffer()), unlock.value)
    unlock.value = ''
}
async function apply() {
    const data = preview.value
    if (!data) return
    if (replace.value && !downloaded.value) return download(true)
    if (!confirm(replace.value ? t('backup.verify') : t('backup.confirm'))) return
    await request('restore', { data, replace: replace.value })
    sessionStorage.setItem('restored', '1')
    location.reload()
}
if (sessionStorage.getItem('restored')) {
    status.value = t('backup.done')
    sessionStorage.removeItem('restored')
}
</script>
<template>
    <section class="settings-pane-section">
        <div class="settings-pane-header">
            <h2>{{ t('backup.nav') }}</h2>
        </div>
        <fieldset class="panel backup" :disabled="busy">
            <h3>
                <Download :size="17" />
                {{ t('backup.export') }}
            </h3>
            <p class="muted small">{{ t('backup.scope') }}</p>
            <label>
                <input v-model="cache" type="checkbox" />
                {{ t('backup.cache') }}
            </label>
            <label>
                <input v-model="credentials" type="checkbox" />
                {{ t('backup.secret') }}
            </label>
            <label>
                {{ t('backup.password') }}
                <input v-model="password" type="password" autocomplete="new-password" maxlength="256" />
            </label>
            <p class="small muted">{{ t('backup.hint') }}</p>
            <button class="primary" @click="run(() => download())">{{ t('backup.export') }}</button>
        </fieldset>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
        <p v-if="busy || status" role="status" class="success">{{ busy ? t('backup.progress') : status }}</p>
        <fieldset class="panel backup" :disabled="busy">
            <h3>
                <Upload :size="17" />
                {{ t('backup.restore') }}
            </h3>
            <p class="small muted">{{ t('backup.restoreHint') }}</p>
            <input ref="picker" type="file" hidden accept=".xgloss" @change="choose" />
            <div class="file-choice">
                <button type="button" @click="picker?.click()">
                    <Upload :size="15" />
                    {{ t('backup.choose') }}
                </button>
                <span class="muted small" role="status">{{ file?.name }}</span>
            </div>
            <template v-if="file && !preview">
                <label>
                    {{ t('backup.password') }}
                    <input v-model="unlock" type="password" autocomplete="off" maxlength="256" />
                </label>
                <button :disabled="!file" @click="run(inspect)">{{ t('backup.inspect') }}</button>
            </template>
            <template v-if="preview">
                <strong>
                    {{
                        t('backup.summary', {
                            date: new Date(preview.createdAt).toLocaleDateString(locale),
                            collections: preview.vocabulary.collections.length,
                            words: preview.vocabulary.words.length,
                            pdf: preview.history.length,
                            marks: preview.bookmarks.length,
                        })
                    }}
                </strong>
                <label>
                    <input v-model="replace" type="radio" :value="false" />
                    {{ t('backup.merge') }}
                </label>
                <label>
                    <input v-model="replace" type="radio" :value="true" />
                    {{ t('backup.replace') }}
                </label>
                <label v-if="replace">
                    {{ t('backup.safety') }}
                    <input
                        v-model="safety"
                        :disabled="downloaded"
                        type="password"
                        autocomplete="new-password"
                        maxlength="256"
                    />
                </label>
                <button class="primary" @click="run(apply)">
                    {{ replace && !downloaded ? t('backup.saveFirst') : t('backup.restore') }}
                </button>
            </template>
        </fieldset>
    </section>
</template>
<style scoped>
.backup {
    display: grid;
    gap: 14px;
    justify-items: start;
    margin: 0 0 22px;
    min-width: 0;
    padding: 24px;
}
.file-choice {
    min-width: 0;
    overflow-wrap: anywhere;
}
.file-choice button {
    justify-content: center;
    align-items: center;
}
.file-choice,
.backup h3,
.backup label {
    display: flex;
    gap: 9px;
    align-items: center;
    flex-wrap: wrap;
    margin: 0;
}
.backup p {
    margin: 0;
}
.backup input {
    width: auto;
    max-width: 100%;
}
</style>
