<script setup lang="ts">
import ShadcnSelect from '../../components/ShadcnSelect.vue'
import { ref } from 'vue'

import { appearance } from '../../platform/appearance'
import { request } from '../../platform/messages'
import type { Preferences } from '../../domain/workspace'
import { errorMessage } from '../../domain/models'
import { t } from '../../i18n'
import { Globe, Sun, Moon, Monitor, Check } from '@lucide/vue'

const saving = ref(false),
    error = ref(''),
    saved = ref(false)
const sections = ['forms', 'menu'] as const
function changeFlag(section: (typeof sections)[number], field: string, value: boolean) {
    const options = appearance.value[section]
    void change({
        [section]: { ...options, [field]: !value },
    })
}
const themes = [
    { id: 'auto', icon: Monitor },
    { id: 'light', icon: Sun },
    { id: 'dark', icon: Moon },
] as const
async function change(patch?: Partial<Preferences>) {
    if (!patch && !confirm(t('recent.confirm'))) return
    saving.value = true
    error.value = ''
    saved.value = false
    try {
        if (patch) appearance.value = await request('savePreferences', patch)
        else await request('editHistory', { action: 'clear' })
        saved.value = true
    } catch (e) {
        error.value = errorMessage(e)
    } finally {
        saving.value = false
    }
}
</script>
<template>
    <div class="settings-pane-header">
        <h2>{{ t('pref.appearance') }}</h2>
        <span v-if="saved" class="success small" role="status">
            <Check :size="13" />
            {{ t('pref.saved') }}
        </span>
    </div>
    <div class="settings-split-list">
        <div class="settings-split-row">
            <span>
                <Globe :size="15" />
                {{ t('pref.language') }}
            </span>
            <ShadcnSelect
                class="preference-select"
                align="right"
                :aria-label="t('pref.language')"
                :disabled="saving"
                :model-value="appearance.language"
                :options="[
                    { value: 'auto', label: t('pref.auto') },
                    { value: 'zh-CN', label: '简体中文' },
                    { value: 'zh-TW', label: '繁體中文' },
                    { value: 'en', label: 'English' },
                ]"
                @change="change({ language: $event as Preferences['language'] })"
            />
        </div>
        <div class="settings-split-row">
            <span>{{ t('pref.theme') }}</span>
            <div class="modes">
                <button
                    v-for="item in themes"
                    :key="item.id"
                    :disabled="saving"
                    :aria-pressed="appearance.theme === item.id"
                    @click="change({ theme: item.id })"
                >
                    <component :is="item.icon" :size="15" />
                    {{
                        t(
                            item.id === 'auto'
                                ? 'pref.system'
                                : item.id === 'dark'
                                  ? 'pref.dark'
                                  : 'pref.light',
                        )
                    }}
                </button>
            </div>
        </div>
    </div>
    <slot />
    <template v-for="section in sections" :key="section">
        <div class="settings-pane-header preference-heading">
            <h2>{{ t(section) }}</h2>
        </div>
        <div class="settings-split-list">
            <div v-if="section === 'forms'" class="settings-split-row">
                <span>{{ t('formDisplay') }}</span>
                <div class="modes" role="group" :aria-label="t('formDisplay')">
                    <button
                        v-for="style in ['paired', 'inline'] as const"
                        :key="style"
                        type="button"
                        :aria-pressed="appearance.formDisplay === style"
                        :disabled="saving"
                        @click="change({ formDisplay: style })"
                    >
                        {{ t(style === 'paired' ? 'pairedForms' : 'inlineForm') }}
                    </button>
                </div>
            </div>
            <label v-for="(value, field) in appearance[section]" :key="field" class="settings-split-row">
                {{ t(field === 'enabled' ? (section === 'forms' ? 'enableForms' : 'enableMenu') : field) }}
                <input
                    type="checkbox"
                    :checked="value"
                    :disabled="
                        saving ||
                        (section === 'menu' && field !== 'enabled' && !appearance.menu.enabled) ||
                        (section === 'forms' &&
                            !['enabled', 'smartCase', 'ai'].includes(field) &&
                            !appearance.forms.enabled)
                    "
                    @change="changeFlag(section, field, value)"
                />
            </label>
        </div>
    </template>
    <div class="settings-pane-header preference-heading">
        <h2>{{ t('pref.pdf') }}</h2>
    </div>
    <div class="settings-split-list">
        <div class="settings-split-row">
            {{ t('pref.reader') }}
            <ShadcnSelect
                class="preference-select"
                align="right"
                :aria-label="t('pref.reader')"
                :disabled="saving"
                :model-value="appearance.readerTheme"
                :options="[
                    { value: 'auto', label: t('pref.global') },
                    { value: 'light', label: t('pref.light') },
                    { value: 'dark', label: t('pref.dark') },
                ]"
                @change="change({ readerTheme: $event as Preferences['readerTheme'] })"
            />
        </div>
        <div class="settings-split-row">
            {{ t('pref.layout') }}
            <ShadcnSelect
                class="preference-select"
                align="right"
                :aria-label="t('pref.layout')"
                :disabled="saving"
                :model-value="appearance.layout"
                :options="[
                    { value: 'auto', label: t('pref.adaptive') },
                    { value: 'single', label: t('pdf.singlePage') },
                    { value: 'double', label: t('pdf.twoPages') },
                ]"
                @change="change({ layout: $event as Preferences['layout'] })"
            />
        </div>
        <label v-for="field in ['resume', 'remember'] as const" :key="field" class="settings-split-row">
            {{ t(field === 'resume' ? 'pref.resume' : 'pref.remember') }}
            <input
                type="checkbox"
                :checked="appearance[field]"
                :disabled="saving"
                @change="change({ [field]: !appearance[field] })"
            />
        </label>
        <div class="settings-split-row">
            <span class="muted small">{{ t('pref.historyHint') }}</span>
            <button :disabled="saving" @click="change()">{{ t('recent.clear') }}</button>
        </div>
    </div>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
</template>
<style scoped>
.preference-heading {
    margin-top: 30px;
}
.settings-split-list {
    margin-bottom: 30px;
}
.settings-split-row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}
.settings-split-row > span {
    display: flex;
    align-items: center;
    gap: 8px;
}
.preference-select {
    width: 200px;
    max-width: 100%;
}
input[type='checkbox'] {
    width: 17px;
    height: 17px;
    accent-color: var(--lime);
}
.modes {
    display: flex;
    gap: 4px;
    background: var(--soft);
    border-radius: 9px;
    padding: 4px;
    flex-wrap: wrap;
}
.modes button {
    background: transparent;
    border-color: transparent;
    color: var(--muted);
    box-shadow: none;
}
.modes button[aria-pressed='true'] {
    background: var(--surface);
    border-color: var(--line);
    color: var(--ink);
    box-shadow: 0 1px 4px #0001;
}
</style>
