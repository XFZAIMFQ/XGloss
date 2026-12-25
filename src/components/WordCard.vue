<script setup lang="ts">
import { t } from '../i18n'
import { appearance, readingLanguage } from '../platform/appearance'
import { readingWords } from '../features/reading/word-forms'
import { collectForm, wordKey } from '../domain/lemmatization'
import { inject, computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import {
    defaultTranslationSettings,
    errorMessage,
    sourceLanguageSchema,
    type DefinitionMode,
    type SourceLanguage,
    type TranslationLanguages,
    type TranslationResult,
    type WordRating,
    type WordSource,
} from '../domain/models'
import {
    sourceLanguageOptions,
    sourceLanguageShort,
    targetLanguageFlag,
    targetLanguageOptions,
    targetLanguageShort,
} from '../domain/collections'
import { onReadingChanged, request, translateSelection } from '../platform/messages'
import { isPassageSelection } from '../domain/definitions'
import { ratingLabel } from '../domain/vocabulary'
import ShadcnSelect, { type SelectOption } from './ShadcnSelect.vue'
import WordRatingControls from './WordRatingControls.vue'
import SpotlightButton from './SpotlightButton.vue'
import { Check, ChevronDown, Pencil, Sparkles, Undo2, Volume2, X } from '@lucide/vue'

const props = withDefaults(
    defineProps<{
        text: string
        source: WordSource
        rating: WordRating | undefined
        saveSource?: boolean
        savedMeaning?: string
        spotlight?: { enabled: boolean; setEnabled: (enabled: boolean) => void | Promise<void> }
    }>(),
    { saveSource: true, savedMeaning: undefined, spotlight: undefined },
)
const emit = defineEmits<{ saved: []; close: [] }>()
const translation = ref<TranslationResult>()
const status = ref('')
const feedback = ref('')
const error = ref('')
const translationError = ref('')
const busy = ref(false)
const saving = ref(false)
const onlineAvailable = ref<boolean>()
const mode = ref<DefinitionMode>('simple')
const savedRating = ref<WordRating>()
const previousMeaning = ref<string>()
const selectedMeaning = ref<string>()
const loadingSavedMeaning = ref(false)
const defaultLanguages = ref<TranslationLanguages>({
    sourceLanguage: 'auto',
    targetLanguage: defaultTranslationSettings.targetLanguage,
})
const overrideLanguages = ref<TranslationLanguages>()
const langPopoverOpen = ref(false)
const langCapsuleWrap = ref<HTMLElement>()
let preferredMode: Promise<DefinitionMode> | undefined
let unsubscribeReading: (() => void) | undefined
let feedbackTimer: ReturnType<typeof setTimeout> | undefined
const effectiveSource = computed<SourceLanguage>(
    () => overrideLanguages.value?.sourceLanguage ?? defaultLanguages.value.sourceLanguage,
)
const index = inject(readingWords, undefined)
const custom = ref<string>()
const suggested = computed(() => {
    const english =
        effectiveSource.value === 'en' ||
        (effectiveSource.value === 'auto' && readingLanguage.value.autoEnglish)
    if (!props.saveSource || !english || index?.value.has(wordKey(props.text))) return props.text
    return collectForm(
        props.text,
        appearance.value.forms,
        translation.value?.kind === 'meanings' ? translation.value.form : undefined,
    )
})
const target = computed(() =>
    suggested.value === props.text ? props.text : (custom.value ?? suggested.value),
)
const paired = computed(
    () =>
        appearance.value.formDisplay === 'paired' &&
        (target.value === props.text || target.value === suggested.value),
)
const draft = ref<string>()
const formInput = ref<HTMLInputElement>()
const editButton = ref<HTMLButtonElement>()

async function editForm() {
    draft.value = target.value
    await nextTick()
    formInput.value?.focus()
    formInput.value?.select()
}

async function finishEdit(commit: boolean, restoreFocus = true) {
    if (draft.value === undefined) return
    if (commit) custom.value = draft.value.trim() || undefined
    draft.value = undefined
    if (restoreFocus) {
        await nextTick()
        editButton.value?.focus({ preventScroll: true })
    }
}

function confirmEdit(event: KeyboardEvent) {
    if (event.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    void finishEdit(true)
}

function leaveEditor(event: FocusEvent) {
    if (
        event.relatedTarget instanceof Node &&
        (event.currentTarget as HTMLElement).contains(event.relatedTarget)
    )
        return
    void finishEdit(true, false)
}

watch(suggested, (word) => {
    if (word === props.text) draft.value = undefined
})
const targetRating = computed(
    () => index?.value.get(wordKey(target.value)) ?? (!index ? props.rating : undefined),
)
const effectiveTarget = computed(
    () => overrideLanguages.value?.targetLanguage ?? defaultLanguages.value.targetLanguage,
)
const languagePairLabel = computed(
    () => `${sourceLanguageShort(effectiveSource.value)} → ${targetLanguageShort(effectiveTarget.value)}`,
)
const sourceSelectOptions: readonly SelectOption[] = sourceLanguageOptions.map((option) => ({
    value: option.code,
    label: option.label,
    flag: option.flag,
}))
const targetSelectOptions = computed<SelectOption[]>(() => {
    const base: SelectOption[] = targetLanguageOptions.map((option) => ({
        value: option.value,
        label: option.label,
        flag: option.flag,
    }))
    const current = effectiveTarget.value.trim()
    if (current && !base.some((option) => option.value === current)) {
        base.unshift({
            value: current,
            label: current,
            flag: targetLanguageFlag(current) ?? null,
        })
    }
    return base
})
const onlineMeanings = computed(() =>
    translation.value?.kind === 'meanings' ? translation.value.meanings : [],
)
const contextMatch = computed(() => (props.source.context ? onlineMeanings.value[0]?.text : undefined))
const contextMatchId = useId()
const choices = computed(() => {
    const options: { text: string; partOfSpeech?: string }[] = [...onlineMeanings.value]
    const saved = previousMeaning.value
    if (saved && !options.some(({ text }) => text === saved)) options.push({ text: saved })
    return options
})
const chosenMeaning = computed(() => selectedMeaning.value ?? previousMeaning.value ?? choices.value[0]?.text)
let generation = 0
let translationRequest: AbortController | undefined
const passage = computed(() => translation.value?.kind === 'text' || isPassageSelection(props.text))
const canSave = computed(() => props.text.length <= 200 && !passage.value)
const lookingUp = computed(() => onlineAvailable.value === undefined || busy.value)
watch(
    () => props.rating,
    () => {
        savedRating.value = undefined
    },
)
watch(
    () => props.savedMeaning,
    (next) => {
        if (!props.saveSource) previousMeaning.value = next
    },
)

function clearFeedback() {
    clearTimeout(feedbackTimer)
    feedbackTimer = undefined
    feedback.value = ''
}

function showFeedback(message: string) {
    clearTimeout(feedbackTimer)
    feedback.value = message
    feedbackTimer = setTimeout(() => {
        feedback.value = ''
        feedbackTimer = undefined
    }, 2200)
}

function normalizeRating(rating: WordRating): WordRating {
    return rating.state === 'learning'
        ? { state: 'learning', level: rating.level ?? 1 }
        : { state: rating.state }
}

function cancel() {
    translationRequest?.abort()
    translationRequest = undefined
    busy.value = false
}
watch(
    [
        () => props.text,
        () => props.source.title,
        () => props.source.url,
        () => props.source.context,
        () => props.source.page,
        () => props.source.documentId,
        () => props.source.textFragment,
        () => props.saveSource,
    ],
    async () => {
        cancel()
        clearFeedback()
        custom.value = undefined
        draft.value = undefined
        const current = ++generation
        translation.value = undefined
        status.value = ''
        error.value = ''
        translationError.value = ''
        onlineAvailable.value = undefined
        savedRating.value = undefined
        selectedMeaning.value = undefined
        previousMeaning.value = props.savedMeaning
        loadingSavedMeaning.value = canSave.value && props.saveSource
        overrideLanguages.value = undefined
        langPopoverOpen.value = false
        preferredMode ??= request('definitionMode').catch(() => 'simple')
        void preferredMode.then((preference) => {
            if (current === generation) mode.value = preference
        })
        try {
            const available = await request('translationAvailable')
            if (current === generation) {
                onlineAvailable.value = available
                if (available) void translate()
            }
        } catch (reason) {
            if (current === generation) {
                onlineAvailable.value = false
                translationError.value = errorMessage(reason)
            }
        }
    },
    { immediate: true },
)

const saveSource = computed(() =>
    target.value === props.text ? props.source : { ...props.source, original: props.text },
)
watch(
    [target, saveSource, () => props.saveSource],
    async ([text, source, enabled], _, cleanup) => {
        let stale = false
        cleanup(() => {
            stale = true
        })
        if (!enabled || !canSave.value) {
            loadingSavedMeaning.value = false
            return
        }
        savedRating.value = undefined
        previousMeaning.value = undefined
        loadingSavedMeaning.value = true
        try {
            const saved = await request('encounterMeaning', { text, source })
            if (!stale) previousMeaning.value = saved
        } catch {
            return
        } finally {
            if (!stale) loadingSavedMeaning.value = false
        }
    },
    { immediate: true },
)
async function save(rating: WordRating, options?: { meaning?: string; statusText?: string }) {
    if (saving.value) return
    const current = generation
    const normalized = normalizeRating(rating)
    const meaning = options?.meaning ?? chosenMeaning.value
    saving.value = true
    try {
        await request('saveWord', {
            text: target.value,
            ...normalized,
            source: props.saveSource ? saveSource.value : undefined,
            meaning,
        })
        emit('saved')
        if (current !== generation) return
        savedRating.value = normalized
        previousMeaning.value = meaning
        const message = options?.statusText ?? t('card.saved', { rating: ratingLabel(normalized) })
        status.value = message
        if (options?.statusText) showFeedback(message)
        error.value = ''
    } catch (reason) {
        if (current === generation) error.value = errorMessage(reason)
    } finally {
        saving.value = false
    }
}

function chooseMeaning(meaning: string) {
    selectedMeaning.value = meaning
    const activeRating = savedRating.value ?? targetRating.value
    if (!canSave.value || !activeRating || saving.value || loadingSavedMeaning.value) return
    if (meaning === previousMeaning.value) return
    void save(activeRating, {
        meaning,
        statusText: t('card.meaningUpdated'),
    })
}
function toggleMode() {
    mode.value = mode.value === 'simple' ? 'detailed' : 'simple'
}
async function translate() {
    cancel()
    const controller = new AbortController()
    translationRequest = controller
    busy.value = true
    translationError.value = ''
    try {
        const result = await translateSelection(
            overrideLanguages.value
                ? {
                      text: props.text,
                      context: props.source.context,
                      sourceLanguage: overrideLanguages.value.sourceLanguage,
                      targetLanguage: overrideLanguages.value.targetLanguage,
                  }
                : { text: props.text, context: props.source.context },
            controller.signal,
        )
        if (translationRequest === controller) {
            translation.value = result
            if (
                result.kind === 'meanings' &&
                !result.meanings.some(({ text }) => text === selectedMeaning.value)
            )
                selectedMeaning.value = undefined
        }
    } catch (reason) {
        if (translationRequest === controller) translationError.value = errorMessage(reason)
    } finally {
        if (translationRequest === controller) {
            busy.value = false
            translationRequest = undefined
        }
    }
}
function cancelByUser() {
    cancel()
    status.value = t('translation.cancelled')
}
async function openSettings() {
    try {
        await request('openTranslationSettings')
    } catch (reason) {
        error.value = errorMessage(reason)
    }
}
function speak() {
    speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(props.text)
    utterance.lang = 'en-US'
    speechSynthesis.speak(utterance)
}
async function loadTranslationLanguages() {
    try {
        defaultLanguages.value = await request('translationLanguages')
    } catch {
        // Keep existing defaults if background is temporarily unavailable.
    }
}
function changeCardSource(next: string) {
    const parsed = sourceLanguageSchema.safeParse(next)
    if (!parsed.success) return
    overrideLanguages.value = {
        sourceLanguage: parsed.data,
        targetLanguage: effectiveTarget.value,
    }
    if (onlineAvailable.value) void translate()
}
function changeCardTarget(next: string) {
    const trimmed = next.trim()
    if (!trimmed) return
    overrideLanguages.value = {
        sourceLanguage: effectiveSource.value,
        targetLanguage: trimmed,
    }
    if (onlineAvailable.value) void translate()
}
function onOutsideLangPointerDown(event: PointerEvent) {
    if (!langPopoverOpen.value || !langCapsuleWrap.value) return
    if (!event.composedPath().includes(langCapsuleWrap.value)) langPopoverOpen.value = false
}
function onCardEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.isComposing) return
    if (draft.value !== undefined) {
        event.preventDefault()
        event.stopPropagation()
        void finishEdit(false)
        return
    }
    if (!langPopoverOpen.value) return
    event.preventDefault()
    event.stopPropagation()
    if (langCapsuleWrap.value?.querySelector('[role="listbox"]')) return
    langPopoverOpen.value = false
}
onMounted(() => {
    void loadTranslationLanguages()
    unsubscribeReading = onReadingChanged((change) => {
        if (change === 'translationLanguages') void loadTranslationLanguages()
    })
    document.addEventListener('pointerdown', onOutsideLangPointerDown, { capture: true })
    document.addEventListener('keydown', onCardEscape, { capture: true })
})
onBeforeUnmount(() => {
    generation++
    clearFeedback()
    cancel()
    unsubscribeReading?.()
    document.removeEventListener('pointerdown', onOutsideLangPointerDown, { capture: true })
    document.removeEventListener('keydown', onCardEscape, { capture: true })
})
</script>

<template>
    <section class="word-card" :aria-label="passage ? t('card.passageLabel') : t('card.label', { text })">
        <header class="card-toolbar">
            <button
                type="button"
                class="icon-button"
                :aria-label="t('card.speak')"
                :title="t('card.speak')"
                @click="speak"
            >
                <Volume2 :size="16" />
            </button>
            <h2 :title="text">{{ text }}</h2>
            <div class="card-actions">
                <button v-if="!passage" type="button" class="quiet detail-toggle" @click="toggleMode">
                    {{ mode === 'simple' ? t('card.detailed') : t('card.simple') }}
                </button>
                <SpotlightButton
                    v-if="spotlight"
                    :enabled="spotlight.enabled"
                    :set-enabled="spotlight.setEnabled"
                />
                <button
                    type="button"
                    class="icon-button"
                    :aria-label="t('card.close')"
                    :title="t('card.close')"
                    @click="emit('close')"
                >
                    <X :size="17" />
                </button>
            </div>
        </header>
        <div class="word-card-content" aria-live="polite">
            <div
                v-if="canSave && suggested !== text"
                class="form-choice"
                role="group"
                :aria-label="t('saveAs')"
            >
                <span>{{ t('saveAs') }}</span>
                <div v-if="draft !== undefined" class="form-editor" @focusout="leaveEditor">
                    <input
                        ref="formInput"
                        v-model="draft"
                        :aria-label="t('editForm')"
                        maxlength="200"
                        autocomplete="off"
                        spellcheck="false"
                        :disabled="saving"
                        @keydown.enter="confirmEdit"
                    />
                    <button
                        type="button"
                        class="form-confirm"
                        :aria-label="t('confirmForm')"
                        @click="finishEdit(true)"
                    >
                        <Check :size="15" />
                    </button>
                    <button type="button" :aria-label="t('common.cancel')" @click="finishEdit(false)">
                        <X :size="15" />
                    </button>
                </div>
                <template v-else-if="paired">
                    <div class="form-pair">
                        <button
                            v-for="word in [suggested, text]"
                            :key="word"
                            type="button"
                            :title="word"
                            :aria-pressed="target === word"
                            :disabled="saving"
                            @click="custom = word === text ? text : undefined"
                        >
                            <Check v-if="target === word" :size="12" />
                            <span>{{ word }}</span>
                        </button>
                    </div>
                    <button
                        ref="editButton"
                        type="button"
                        :title="t('editForm')"
                        :aria-label="t('editForm')"
                        :disabled="saving"
                        @click="editForm"
                    >
                        <Pencil :size="13" />
                    </button>
                </template>
                <template v-else>
                    <button
                        ref="editButton"
                        type="button"
                        class="form-word"
                        :title="t('editForm')"
                        :disabled="saving"
                        @click="editForm"
                    >
                        <span :title="target">{{ target }}</span>
                        <Pencil :size="12" />
                    </button>
                    <button
                        type="button"
                        class="form-switch"
                        :disabled="saving"
                        @click="custom = target === text ? undefined : text"
                    >
                        <Undo2 :size="13" />
                        {{ t(target === text ? 'useForm' : 'useOriginal') }}
                    </button>
                </template>
            </div>
            <p v-if="lookingUp" class="definition muted" role="status">
                {{ passage ? t('card.translating') : t('card.lookingUp') }}
            </p>
            <p v-else-if="translation?.kind === 'text'" class="definition translation">
                {{ translation.text }}
            </p>
            <div
                v-else-if="choices.length"
                class="meaning-options"
                role="group"
                :aria-label="t('card.choices')"
            >
                <span v-if="contextMatch" :id="contextMatchId" hidden>{{ t('card.bestMatch') }}</span>
                <button
                    v-for="meaning in choices"
                    :key="meaning.text"
                    type="button"
                    class="meaning-option"
                    :aria-pressed="meaning.text === chosenMeaning"
                    :aria-describedby="meaning.text === contextMatch ? contextMatchId : undefined"
                    :disabled="saving || loadingSavedMeaning"
                    @click="chooseMeaning(meaning.text)"
                >
                    <span>{{ meaning.text }}</span>
                    <small v-if="mode === 'detailed' && meaning.partOfSpeech" class="muted">
                        {{ meaning.partOfSpeech }}
                    </small>
                    <span
                        v-if="meaning.text === contextMatch"
                        class="context-match"
                        :title="t('card.bestMatch')"
                        aria-hidden="true"
                    >
                        <Sparkles :size="13" />
                    </span>
                </button>
            </div>
            <p v-else-if="!onlineAvailable" class="muted">
                {{ passage ? t('card.configureForPassage') : t('card.configureTranslation') }}
            </p>
            <blockquote v-if="!passage && mode === 'detailed' && source.context">
                {{ source.context }}
            </blockquote>
            <p v-if="translationError" role="alert" class="error small">{{ translationError }}</p>
            <p v-if="error" role="alert" class="error small">{{ error }}</p>
            <p v-else-if="feedback" class="success small">{{ feedback }}</p>
        </div>
        <footer class="card-footer">
            <WordRatingControls
                v-if="canSave"
                :word="text"
                :rating="savedRating ?? targetRating"
                :busy="saving || lookingUp || loadingSavedMeaning"
                @rate="save"
            />
            <div class="card-footer-right">
                <button
                    v-if="busy"
                    type="button"
                    class="quiet online-lookup"
                    :aria-label="t('card.cancelTranslation')"
                    @click="cancelByUser"
                >
                    {{ t('common.cancel') }}
                </button>
                <button
                    v-else-if="onlineAvailable === false"
                    type="button"
                    class="quiet online-lookup"
                    @click="openSettings"
                >
                    {{ t('common.settings') }}
                </button>
                <button
                    v-else-if="onlineAvailable && !translation"
                    type="button"
                    class="quiet online-lookup"
                    @click="translate"
                >
                    {{ t('card.retry') }}
                </button>
                <div ref="langCapsuleWrap" class="lang-capsule-wrap">
                    <button
                        type="button"
                        class="lang-capsule-button"
                        :aria-expanded="langPopoverOpen"
                        aria-haspopup="dialog"
                        :aria-label="t('card.languagePair')"
                        @click.stop="langPopoverOpen = !langPopoverOpen"
                    >
                        <span>{{ languagePairLabel }}</span>
                        <ChevronDown :size="11" />
                    </button>
                    <div
                        v-if="langPopoverOpen"
                        class="wordcard-lang-popover"
                        role="dialog"
                        :aria-label="t('card.languagePair')"
                    >
                        <div class="wordcard-lang-field">
                            <span>{{ t('card.sourceLanguage') }}</span>
                            <ShadcnSelect
                                :model-value="effectiveSource"
                                :options="sourceSelectOptions"
                                size="sm"
                                placement="auto"
                                :aria-label="t('card.sourceLanguage')"
                                @update:model-value="changeCardSource"
                            />
                        </div>
                        <div class="wordcard-lang-field">
                            <span>{{ t('card.targetLanguage') }}</span>
                            <ShadcnSelect
                                :model-value="effectiveTarget"
                                :options="targetSelectOptions"
                                size="sm"
                                placement="auto"
                                :aria-label="t('card.targetLanguage')"
                                @update:model-value="changeCardTarget"
                            />
                        </div>
                        <p class="wordcard-lang-hint">{{ t('card.tempLanguageHint') }}</p>
                    </div>
                </div>
            </div>
        </footer>
        <span class="reading-announcement" role="status">{{ status }}</span>
    </section>
</template>
