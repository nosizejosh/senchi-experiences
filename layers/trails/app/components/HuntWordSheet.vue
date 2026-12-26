<script setup lang="ts">
/**
 * Typing the word on a card (#934, D386): one box; the server knows which
 * treasure it belongs to. A find opens its story here, to read while the
 * team waits for its next one to count.
 */
import type { HuntView } from '../../server/utils/huntData'

const props = defineProps<{ view: HuntView, busy: boolean, refused: string, /** The treasure just found */ found: string | null }>()
const emit = defineEmits<{ close: [], word: [string] }>()
const word = ref('')
const got = computed(() => props.view.treasures.find(t => t.id === props.found)?.found ?? null)
const head = ref<HTMLElement | null>(null)
watch(got, g => g && nextTick(() => head.value?.focus()))
const open = computed(() => props.view.treasures.filter(t => !t.found))
</script>

<template>
  <SlideSheet labelledby="w-h" @close="emit('close')">
    <template #top><h2 id="w-h" ref="head" tabindex="-1" class="font-heading text-xl font-extrabold outline-none">{{ got ? got.name : 'What does the card say?' }}</h2></template>
    <div class="px-5 pb-6 pt-1">
      <template v-if="got">
        <p class="font-bold" role="status">Found. Your flag is up.</p>
        <img v-if="got.photo" class="mt-3 w-full rounded-ds-l" :src="got.photo.src" :alt="got.photo.alt" loading="lazy">
        <p class="mt-3 text-lg">{{ got.story }}</p>
        <audio v-if="got.audio" class="mt-3 w-full" controls preload="none" :src="got.audio" />
        <p v-if="view.nextFindAt" class="wait mt-4"><b>Take your time to the next one.</b> It counts from {{ view.nextFindAt.slice(11, 16) }}. Every team waits {{ view.waitMinutes }} minutes, so running gains nothing.</p>
        <button type="button" class="main mt-4" @click="emit('close')">Back to the hunt</button>
      </template>
      <form v-else @submit.prevent="word.trim() && emit('word', word)">
        <label for="w-word">Stop, then type its word and number.</label>
        <input id="w-word" v-model="word" class="field mt-2" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go" maxlength="30" placeholder="WORD 23" :aria-invalid="!!refused" aria-describedby="w-no">
        <p id="w-no" class="mt-2 font-bold" role="alert">{{ refused }}</p>
        <button type="submit" class="main mt-3" :disabled="busy || !word.trim()">{{ busy ? 'Checking…' : 'We found it' }}</button>
        <h3 class="mt-6 text-lg font-extrabold">Still hidden from you</h3>
        <ul class="mt-1"><li v-for="t in open" :key="t.id" class="clue">{{ t.hint }}</li></ul>
      </form>
    </div>
  </SlideSheet>
</template>

<style scoped>
.field { display: block; width: 100%; min-height: 56px; padding: 0 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: #fff; font-size: 1.375rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: var(--ds-ink); }
.field::placeholder { font-weight: 600; color: var(--ds-ink-muted); opacity: 1; }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.wait { padding: 0.75rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-calm); }
.clue { padding: 0.75rem 0; border-top: 1px solid var(--ds-line); }
h2:focus-visible { outline: none; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
