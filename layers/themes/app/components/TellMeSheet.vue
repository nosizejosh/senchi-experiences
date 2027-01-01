<script setup lang="ts">
/**
 * What follows Tell me (#827, D351): the guest's own words, still in their
 * box and still theirs to change or say again, my reply, and every way on in
 * one list, none of it hidden sideways. The first tile hands over to the
 * planner with the words; the questions after that (which day, how many) are
 * the planner's. An occasion that is coming soon can't be planned, so it
 * opens its own page. Loaded with the first answer, never before.
 *
 * What I understood comes back as chips they can change (`TellMeHeard`), and
 * with a place, a way into the other door: Stays near it (#1270, D470).
 */
import { useHeard } from '../../../catalogue/app/composables/useHeard'
import type { PlannerRules } from '../../../catalogue/shared/utils/plannerDefaults'

interface ThemeTile {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tokens: ThemeTokens
  tagline: string | null
}
const props = defineProps<{
  words: string
  /** The occasions, asked for by the box as this sheet opens */
  themes: ThemeTile[]
  thinking: boolean
  /** Leave this occasion out of the answer (on its own page) */
  exclude?: string
  /** Planning with friends (#1131): the planner opens Plan it together once the day has its stops, however often they tell me again (#1226) */
  together?: boolean
}>()
const emit = defineEmits<{ close: [], words: [text: string] }>()

/** What I answer to, and what the box holds while it's being changed */
const asked = ref(props.words.trim())
const said = ref(asked.value)
function ask() {
  const text = said.value.trim()
  if (!text) return
  asked.value = text
  emit('words', text)
}
const speech = useSpeech((text) => {
  said.value = text
  ask()
})
watch(() => speech.heard.value, (h) => { if (speech.listening.value && h) said.value = h })
const changed = computed(() => said.value.trim() !== asked.value)

/* Said back: where, when and the feel; a place said is where they are going from then on, on this phone (#1270, D470) */
const proven = useProvenPlaces()
const { heard, usual, usualWords } = useHeard(() => asked.value, () => proven.value)
const { to, setTo, setFrom } = useTrip()
/** Picked from a chip: it stands until they say something else, whatever our own list, coming late, would read in the same words */
const picked: { to?: string, from?: string } = {}
watch(() => heard.value, (h, was) => {
  if (h.to && h.to.name !== was?.to?.name && picked.to !== asked.value) setTo(h.to)
  if (h.from && h.from.name !== was?.from?.name && picked.from !== asked.value) setFrom(h.from)
}, { immediate: true })
// The travel settings, which some pages with a box haven't asked for
const { data: rules } = useNuxtData<PlannerRules>('planner-rules')
onMounted(async () => { rules.value ??= await $fetch<PlannerRules>('/api/planner-rules').catch(() => undefined) })
function change(text: string) {
  said.value = text
  ask()
}
/** The nights the Stays row is for, and how it says them */
const nights = computed(() => ({ range: heard.value.range ?? usual.value, words: heard.value.when && heard.value.when !== 'days' ? heard.value.when : heard.value.whenWords ?? usualWords.value }))

const suggestions = computed(() => {
  const list = props.themes.filter(t => t.slug !== props.exclude)
  const slugs = list.map(t => t.slug)
  // By what they said beside the place: "near Akosombo" is where, not a boat day; with nothing else to go by, the place too
  const found = suggestOccasions(heard.value.rest, slugs)
  return (found.length ? found : suggestOccasions(asked.value, slugs)).map(slug => list.find(t => t.slug === slug)).filter((t): t is ThemeTile => !!t)
})
const reply = computed(() => {
  if (props.thinking) return 'Let me think…'
  const first = suggestions.value[0]
  if (!first) return 'I don\'t have a ready plan for that, so let\'s build one. Which is it closer to?'
  const m = moodOf(first.slug)
  const h = heard.value
  if (h.to && to.value && m !== 'events') {
    const what = m === 'work' ? 'work trip' : m === 'celebrating' ? 'celebration' : h.when === 'midweek' ? 'midweek break' : /weekend/i.test(asked.value) ? 'weekend' : 'break'
    return `A ${h.feel ? `${h.feel} ` : ''}${what} near ${to.value.name}. Pick one and I'll plan it.`
  }
  if (m === 'events') return 'I can help with that. Pick one and I\'ll plan it.'
  if (m === 'work') return 'Sounds like a work trip. Pick one and I\'ll plan it.'
  return m === 'celebrating' ? 'Sounds like a celebration. Pick one and I\'ll plan it.' : 'Sounds like a proper break. Pick one and I\'ll plan it.'
})

/* Where each tile goes; the planner takes up to 120 characters of the words. The day I understood goes with them, so it isn't asked again. A place never goes in an address: the planner reads it from the phone */
const carry = computed(() => { const words = heard.value.rest.slice(0, 120).trim(); return `${words ? `&said=${encodeURIComponent(words)}` : ''}${heard.value.range ? `&on=${heard.value.range.date}` : ''}${props.together ? '&together=1' : ''}` })
const occasionLink = (t: ThemeTile) => t.status === 'bookable' ? `${planPath(t.slug)}?chat=1${carry.value}` : `${occasionPath(t.slug)}${props.together ? '?together=1' : ''}`
const ownLinkTo = (mood: Mood) => `/plan?mood=${mood}${carry.value}`
const ownMood = computed<Mood>(() => suggestions.value[0] ? moodOf(suggestions.value[0].slug) : 'escaping')
const config = useRuntimeConfig().public
const route = useRoute()
const askHref = whatsappLink(config.supportWhatsapp as string | undefined, `${window.location.origin}${route.path}`)
const swatch = (t: ThemeTile) => {
  const s = safeTokens(t.tokens)
  return { background: s.accent, color: s.accentInk }
}

/* The reply is read out when the sheet opens and again when it changes; the keyboard stays down */
const heading = ref<HTMLElement | null>(null)
onMounted(() => nextTick(() => heading.value?.focus({ preventScroll: true })))
</script>

<template>
  <SlideSheet labelledby="tell-reply" @close="emit('close')">
    <template #top>
      <p class="text-sm font-semibold text-ds-ink-muted">{{ speech.listening.value ? 'Listening. Tap stop when you are done.' : 'You told me' }}</p>
    </template>
    <form class="told mx-4" @submit.prevent="ask">
      <label for="tell-again" class="sr-only">What you told me. Change it and I answer again</label>
      <!-- Grows with the words, so a long thought is read back whole -->
      <div class="told-grow" :data-words="said">
        <textarea id="tell-again" v-model="said" rows="1" maxlength="300" enterkeyhint="go" autocomplete="off" :placeholder="speech.listening.value ? 'Listening…' : 'Tell me again'" @keydown.enter.exact.prevent="ask" />
      </div>
      <TalkButton :has-text="changed && !!said.trim()" :listening="speech.listening.value" :supported="speech.supported.value" send-label="Ask again" @listen="speech.toggle()" />
    </form>
    <TellMeHeard :words="asked" :heard="heard" :rules="rules ?? null" :proven="proven" @words="change" @picked="picked[$event] = asked" />
    <h2 id="tell-reply" ref="heading" tabindex="-1" class="tell-reply" aria-live="polite">{{ reply }}</h2>
    <ul v-if="!thinking" class="ways">
      <template v-if="suggestions.length">
        <li v-for="t in suggestions" :key="t.slug">
          <NuxtLink :to="occasionLink(t)" class="way" :data-tile="t.slug">
            <span class="swatch" :style="swatch(t)" aria-hidden="true">
              <svg v-if="moodOf(t.slug) === 'celebrating'" width="54" height="34" viewBox="0 0 72 44"><circle cx="12" cy="12" r="5" fill="var(--ds-sun)" /><rect x="30" y="4" width="9" height="9" rx="2" fill="currentColor" opacity=".55" transform="rotate(20 34 8)" /><circle cx="58" cy="20" r="7" fill="var(--ds-sun)" /><path d="M16 38l10-8 6 10z" fill="currentColor" opacity=".4" /></svg>
              <svg v-else-if="moodOf(t.slug) !== 'events'" width="54" height="34" viewBox="0 0 72 44"><circle cx="52" cy="14" r="10" fill="var(--ds-sun)" /><path d="M0 30c9 0 9-5 18-5s9 5 18 5 9-5 18-5 9 5 18 5v14H0z" fill="currentColor" opacity=".35" /></svg>
            </span>
            <span class="way-words">
              <span class="way-name">{{ t.name }}</span>
              <span class="way-line">{{ t.status === 'interest' ? 'Coming soon. Ask to be told when it opens' : t.tagline }}</span>
            </span>
            <svg class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </NuxtLink>
        </li>
        <li v-if="to"><TellMeStays :to="to" :range="nights.range" :when-words="nights.words" :who="heard.who" :rules="rules ?? null" /></li>
        <!-- Build your own (#111): an empty day in the first answer's mood -->
        <li>
          <NuxtLink :to="ownLinkTo(ownMood)" class="way" data-tile="own">
            <span class="swatch is-own" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
            <span class="way-words"><span class="way-name">Make it yours</span><span class="way-line">Start from an empty day, with your words on it</span></span>
            <svg class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </NuxtLink>
        </li>
      </template>
      <template v-else>
        <li v-if="to"><TellMeStays :to="to" :range="nights.range" :when-words="nights.words" :who="heard.who" :rules="rules ?? null" /></li>
        <li>
          <NuxtLink :to="ownLinkTo('celebrating')" class="way" data-tile="celebrating">
            <span class="swatch bg-ds-surface-tint" aria-hidden="true"><svg width="54" height="40" viewBox="0 0 54 40"><circle cx="10" cy="10" r="5" fill="var(--ds-hibiscus)" /><rect x="24" y="2" width="8" height="8" rx="2" fill="var(--ds-mango)" transform="rotate(20 28 6)" /><circle cx="44" cy="18" r="6" fill="var(--ds-sun)" /><path d="M6 34l10-8 6 10z" fill="var(--ds-lagoon)" /></svg></span>
            <span class="way-words"><span class="way-name">A celebration</span><span class="way-line">Build it with me</span></span>
            <svg class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </NuxtLink>
        </li>
        <li>
          <NuxtLink :to="ownLinkTo('escaping')" class="way" data-tile="escaping">
            <span class="swatch bg-ds-calm" aria-hidden="true"><svg width="54" height="40" viewBox="0 0 54 40"><circle cx="38" cy="14" r="10" fill="var(--ds-sun)" /><path d="M0 28c9 0 9-5 18-5s9 5 18 5 9-5 18-5v17H0z" fill="var(--ds-lagoon)" /></svg></span>
            <span class="way-words"><span class="way-name">A getaway</span><span class="way-line">Build it with me</span></span>
            <svg class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
          </NuxtLink>
        </li>
      </template>
      <li v-if="askHref">
        <a :href="askHref" target="_blank" rel="noopener" class="way" data-tile="person">
          <span class="swatch bg-ds-surface-muted" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20l1.3-4.2A8 8 0 1 1 8.4 18.800z" /></svg></span>
          <span class="way-words"><span class="way-name">Ask a person</span><span class="way-line">On WhatsApp</span></span>
          <svg class="flex-none" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </a>
      </li>
    </ul>
  </SlideSheet>
</template>

<style scoped>
.told { display: flex; align-items: flex-end; gap: 0.5rem; padding: 5px 5px 5px 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-xl); background: var(--ds-surface-raised); }
.told:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 2px var(--ds-ink); }
.told-grow { display: grid; flex: 1; min-width: 0; padding: 10px 0; font-size: 1rem; line-height: 1.5rem; font-weight: 600; }
.told-grow::after { content: attr(data-words) ' '; visibility: hidden; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 6rem; }
.told-grow::after, .told-grow textarea { grid-area: 1 / 1; }
.told-grow textarea { width: 100%; padding: 0; border: 0; outline: none; box-shadow: none; resize: none; overflow: auto; background: transparent; font: inherit; color: inherit; }
.tell-reply { margin: 1.5rem 1.25rem 0.875rem; font-size: 1.5rem; line-height: 1.8125rem; font-weight: 800; letter-spacing: -0.025em; outline: none; }
.ways { padding: 0 1.25rem max(1.25rem, env(safe-area-inset-bottom)); }
.ways > li { border-top: 1px solid var(--ds-line); }
.ways :deep(.way) { display: flex; align-items: center; gap: 0.875rem; padding: 0.75rem 0; color: var(--ds-ink); text-decoration: none; }
.ways :deep(.way:hover .way-name) { text-decoration: underline; text-underline-offset: 3px; }
.ways :deep(.way:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; border-radius: var(--ds-radius-m); }
.ways :deep(.way-words) { flex: 1; min-width: 0; }
.ways :deep(.way-name) { display: block; font-size: 1.125rem; line-height: 1.4375rem; font-weight: 800; letter-spacing: -0.01em; }
.ways :deep(.way-line) { display: block; margin-top: 2px; font-size: 0.875rem; line-height: 1.1875rem; color: var(--ds-ink-muted); }
.ways :deep(.swatch) { display: grid; flex: none; place-items: center; width: 72px; height: 64px; overflow: hidden; border-radius: var(--ds-radius-l); }
.ways :deep(.swatch.is-own) { border: 2px dashed var(--ds-line-strong); color: var(--ds-lagoon-deep); }
</style>
