<script setup lang="ts">
/**
 * "Tell me": the guest types, or says, what they have in mind and I answer
 * with up to three occasions (suggestOccasions). One component for every
 * place it appears (#183): the home page, an occasion page, the 404, and
 * later the stays flow and the search-or-speak box (#109). It answers where
 * it is; it never sends the guest somewhere else to ask.
 */
interface ThemeTile {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tokens: ThemeTokens
  tagline: string | null
}

const props = withDefaults(defineProps<{
  /** Unique per page, for the label */
  inputId?: string
  placeholder?: string
  /** Put the cursor in the box when it appears (when opened by a tap) */
  autofocus?: boolean
  /** Leave this occasion out of the answer (on its own page) */
  exclude?: string
}>(), { inputId: 'tell-me', placeholder: 'A quiet weekend for two in March', autofocus: false, exclude: undefined })

const { data: themes } = useFetch<ThemeTile[]>('/api/themes', { default: () => [], key: 'themes-list' })

const said = ref('')
const asked = ref(false)
watch(said, () => { asked.value = false })
const suggestions = computed(() => {
  if (!asked.value) return []
  const list = themes.value.filter(t => t.slug !== props.exclude)
  return suggestOccasions(said.value, list.map(t => t.slug))
    .map(slug => list.find(t => t.slug === slug))
    .filter((t): t is ThemeTile => !!t)
})
const reply = computed(() => {
  const first = suggestions.value[0]
  if (!first) return 'I\'m not sure yet. Tell me who\'s coming and what for, or pick an occasion.'
  const m = moodOf(first.slug)
  if (m === 'events') return 'I can help with that. Here\'s where I\'d start:'
  if (m === 'work') return 'Sounds like a work trip. Here\'s where I\'d start:'
  return m === 'celebrating' ? 'Sounds like a celebration. Here\'s where I\'d start:' : 'Sounds like a proper break. Here\'s where I\'d start:'
})
function ask() {
  if (!said.value.trim()) return
  asked.value = true
}
const speech = useSpeech((text) => {
  said.value = text
  ask()
})
watch(() => speech.heard.value, (h) => { if (speech.listening.value && h) said.value = h })

const input = ref<HTMLInputElement | null>(null)
onMounted(() => { if (props.autofocus) input.value?.focus() })

/** The home page clears the answer when a mood is picked */
function reset() {
  asked.value = false
}
defineExpose({ reset })
</script>

<template>
  <div>
    <form
      role="search"
      class="tell-box flex max-w-xl items-center gap-2 rounded-full border border-ds-line bg-ds-surface-raised py-1.5 pl-5 pr-1.5 shadow-ds-float"
      @submit.prevent="ask"
    >
      <label :for="inputId" class="sr-only">Tell me what you have in mind</label>
      <input
        :id="inputId"
        ref="input"
        v-model="said"
        type="text"
        enterkeyhint="go"
        autocomplete="off"
        :placeholder="speech.listening.value ? 'Listening…' : placeholder"
        class="tell-input min-w-0 flex-1 bg-transparent py-3 text-base text-ds-ink outline-none placeholder:text-ds-ink-muted"
      >
      <button
        v-if="said.trim() && !speech.listening.value"
        type="submit"
        class="h-11 shrink-0 rounded-full bg-ds-primary px-4 text-sm font-bold text-ds-on-primary hover:bg-ds-primary-hover"
      >
        Ask
      </button>
      <button
        v-if="speech.supported.value"
        type="button"
        class="orb size-14 shrink-0"
        :class="{ 'is-listening': speech.listening.value }"
        :aria-pressed="speech.listening.value"
        :aria-label="speech.listening.value ? 'Stop listening' : 'Speak instead of typing'"
        @click="speech.toggle()"
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><path d="M12 17v5" /></svg>
      </button>
    </form>
    <p v-if="speech.supported.value" class="mt-2 max-w-xl pl-5 text-xs text-ds-ink-muted">
      {{ speech.listening.value ? 'Listening. Tap the mic again when you are done.' : 'The mic uses your browser\'s speech-to-text.' }}
    </p>

    <div aria-live="polite" class="max-w-xl">
      <template v-if="asked">
        <p class="mt-6 text-base font-semibold text-ds-ink">
          {{ reply }}
        </p>
        <ul v-if="suggestions.length" class="tell-rail mt-3">
          <li v-for="t in suggestions" :key="t.slug" class="tell-item">
            <OccasionPostcard :slug="t.slug" :name="t.name" :tagline="t.tagline" :status="t.status" :tokens="t.tokens" />
          </li>
        </ul>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* The focus ring goes round the whole pill, not a square inside it */
.tell-input:focus, .tell-input:focus-visible { outline: none; box-shadow: none; }
.tell-box:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 2px var(--ds-ink); }
.orb {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--ds-radius-pill);
  color: var(--ds-ink);
  background: radial-gradient(circle at 35% 30%, #fbe3b0 0%, var(--ds-sun) 42%, var(--ds-mango) 100%);
  box-shadow: 0 0 0 6px rgb(242 179 61 / 0.22);
}
.orb:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 3px; }
.orb.is-listening { animation: halo 1.4s ease-in-out infinite; }
@keyframes halo {
  0%, 100% { box-shadow: 0 0 0 6px rgb(242 179 61 / 0.25), 0 0 0 14px rgb(242 179 61 / 0.10); }
  50% { box-shadow: 0 0 0 10px rgb(242 179 61 / 0.32), 0 0 0 22px rgb(242 179 61 / 0.14); }
}
/* One card per row on phones, the next peeking in; three across from tablets up */
.tell-rail { display: flex; gap: 12px; margin: 0 -1rem; padding: 0 1rem 4px; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding: 0 1rem; scrollbar-width: none; }
.tell-rail::-webkit-scrollbar { display: none; }
.tell-item { flex: 0 0 78%; scroll-snap-align: start; }
@media (min-width: 640px) {
  .tell-rail { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; padding: 0; overflow: visible; }
  .tell-item { flex: none; }
}
@media (prefers-reduced-motion: reduce) {
  .orb.is-listening { animation: none; }
}
</style>
