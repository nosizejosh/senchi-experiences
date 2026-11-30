<script setup lang="ts">
/**
 * Guest home, v2 (#112, Direction C, D36). One question, "Escaping or
 * celebrating?", answered by tapping a postcard (the page turns to that
 * mood) or by telling the buddy in words or by voice. The words go through
 * suggestOccasions(), the first simple step of the planner (#111); nothing
 * is booked from here. Server-rendered with every occasion listed, so it
 * works without JavaScript and for crawlers. Voice uses the browser's own
 * speech-to-text and is asked for only when the mic is tapped (D37).
 */
definePageMeta({ layout: 'guest', auth: false })

interface ThemeTile {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tokens: ThemeTokens
  tagline: string | null
}
interface ExperienceCard {
  slug: string
  name: string
  partnerName: string
  guestPricePesewas: number | null
  priceBasis: string
  durationMinutes: number | null
}
type Choice = 'escaping' | 'celebrating'

const config = useRuntimeConfig().public
const appName = config.appName || 'Senchi Experiences'
const [{ data: themes }, { data: experiences }] = await Promise.all([
  useFetch<ThemeTile[]>('/api/themes', { default: () => [] }),
  useFetch<ExperienceCard[]>('/api/experiences', { default: () => [] })
])

const inMood = (m: Mood) => themes.value.filter(t => moodOf(t.slug) === m)
const groups = computed(() => [
  { mood: 'escaping' as const, title: 'Escaping', items: inMood('escaping') },
  { mood: 'celebrating' as const, title: 'Celebrating', items: inMood('celebrating') },
  { mood: 'family' as const, title: 'Family occasions', items: inMood('family') }
].filter(g => g.items.length))

/* The answer cards: the page turns to the chosen mood */
const mood = ref<Choice | null>(null)
const moodHeading = ref<HTMLElement | null>(null)
async function choose(m: Choice) {
  mood.value = mood.value === m ? null : m
  asked.value = false
  if (mood.value) {
    await nextTick()
    moodHeading.value?.focus({ preventScroll: true })
    moodHeading.value?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
  }
}
const prefersReducedMotion = () => import.meta.client && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/* "Tell me": words or voice, answered with up to three occasions */
const said = ref('')
const asked = ref(false)
watch(said, () => { asked.value = false })
const suggestions = computed(() => {
  if (!asked.value) return []
  return suggestOccasions(said.value, themes.value.map(t => t.slug))
    .map(slug => themes.value.find(t => t.slug === slug))
    .filter((t): t is ThemeTile => !!t)
})
const reply = computed(() => {
  const first = suggestions.value[0]
  if (!first) return 'I\'m not sure yet. Tap escaping or celebrating, or tell me who\'s coming and what for.'
  const m = moodOf(first.slug)
  if (m === 'family') return 'I can help with that. Here\'s where I\'d start:'
  return m === 'celebrating' ? 'Sounds like a celebration. Here\'s where I\'d start:' : 'Sounds like a proper break. Here\'s where I\'d start:'
})
function ask() {
  if (!said.value.trim()) return
  mood.value = null
  asked.value = true
}

interface SpeechResultEvent { results: ArrayLike<ArrayLike<{ transcript: string }>> }
interface SpeechRec { lang: string, interimResults: boolean, onresult: ((e: SpeechResultEvent) => void) | null, onend: (() => void) | null, onerror: (() => void) | null, start: () => void, stop: () => void }
type SpeechRecCtor = new () => SpeechRec
const canListen = ref(false)
const listening = ref(false)
let rec: SpeechRec | null = null
onMounted(() => {
  const w = window as unknown as { SpeechRecognition?: SpeechRecCtor, webkitSpeechRecognition?: SpeechRecCtor }
  canListen.value = !!(w.SpeechRecognition || w.webkitSpeechRecognition)
})
function listen() {
  if (listening.value) {
    rec?.stop()
    return
  }
  const w = window as unknown as { SpeechRecognition?: SpeechRecCtor, webkitSpeechRecognition?: SpeechRecCtor }
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Ctor) return
  rec = new Ctor()
  rec.lang = 'en-GB'
  rec.interimResults = true
  rec.onresult = (e) => {
    said.value = Array.from(e.results).map(r => r[0]?.transcript ?? '').join(' ').trim()
  }
  rec.onerror = () => { listening.value = false }
  rec.onend = () => {
    listening.value = false
    ask()
  }
  listening.value = true
  rec.start()
}
onBeforeUnmount(() => rec?.stop())

const priceLine = (e: ExperienceCard) => {
  const p = formatCedis(e.guestPricePesewas)
  if (!p) return null
  const basis = priceBasisLabel(e.priceBasis)
  return basis ? `${p} ${basis}` : p
}
const hours = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} h` : `${Math.floor(m / 60)} h ${m % 60} min`

useThemeSkin(null)
useSeoMeta({
  title: `${appName}: escaping or celebrating? Trips at Senchi and the Volta`,
  description: 'Day trips, weekends and stays at Senchi on the Volta in Ghana. Tell me the occasion; I arrange the driver, the cruise, the food and the stay with licensed local partners, and you pay by mobile money or card.',
  ogTitle: `${appName}: escaping or celebrating?`,
  ogType: 'website'
})
// Who we are, for search and AI assistants (#117)
const site = useGeoSite()
useHead({ titleTemplate: null, script: ldScript(organizationLd(site)) })
</script>

<template>
  <div
    class="transition-colors duration-500 motion-reduce:transition-none"
    :class="mood === 'celebrating' ? 'bg-ds-surface-tint' : mood === 'escaping' ? 'bg-ds-calm' : ''"
  >
    <section class="mx-auto max-w-5xl px-4 pt-8 sm:pt-14">
      <p class="text-sm text-ds-ink-muted">
        Senchi and the Volta, Ghana
      </p>
      <h1 class="mt-3 max-w-xl font-heading text-[2.625rem] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-6xl">
        Escaping or celebrating?
      </h1>
      <p class="mt-3 max-w-xl text-base text-ds-ink-muted">
        Tap one, or just tell me what you have in mind.
      </p>

      <div class="mt-6 grid max-w-xl grid-cols-2 gap-3">
        <button
          type="button"
          class="answer -rotate-[1.5deg] bg-ds-calm"
          :class="{ 'is-on': mood === 'escaping' }"
          :aria-pressed="mood === 'escaping'"
          @click="choose('escaping')"
        >
          <svg width="54" height="40" viewBox="0 0 54 40" aria-hidden="true"><circle cx="38" cy="14" r="10" fill="var(--ds-sun)" /><path d="M0 28c9 0 9-5 18-5s9 5 18 5 9-5 18-5v17H0z" fill="var(--ds-lagoon)" /></svg>
          <span class="mt-auto text-[1.375rem] font-extrabold tracking-[-0.02em]">Escaping</span>
          <span class="text-sm text-ds-ink-muted">Slow down, switch off</span>
        </button>
        <button
          type="button"
          class="answer rotate-[1.5deg] bg-ds-surface-tint"
          :class="{ 'is-on': mood === 'celebrating' }"
          :aria-pressed="mood === 'celebrating'"
          @click="choose('celebrating')"
        >
          <svg width="54" height="40" viewBox="0 0 54 40" aria-hidden="true"><circle cx="10" cy="10" r="5" fill="var(--ds-hibiscus)" /><rect x="24" y="2" width="8" height="8" rx="2" fill="var(--ds-mango)" transform="rotate(20 28 6)" /><circle cx="44" cy="18" r="6" fill="var(--ds-sun)" /><path d="M6 34l10-8 6 10z" fill="var(--ds-lagoon)" /></svg>
          <span class="mt-auto text-[1.375rem] font-extrabold tracking-[-0.02em]">Celebrating</span>
          <span class="text-sm text-ds-ink-muted">Birthdays, love, big wins</span>
        </button>
      </div>

      <form
        role="search"
        class="mt-7 flex max-w-xl items-center gap-2 rounded-full border border-ds-line bg-ds-surface-raised py-1.5 pl-5 pr-1.5 shadow-ds-float"
        @submit.prevent="ask"
      >
        <label for="tell-me" class="sr-only">Tell me what you have in mind</label>
        <input
          id="tell-me"
          v-model="said"
          type="text"
          enterkeyhint="go"
          autocomplete="off"
          placeholder="A quiet weekend for two in March"
          class="min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-ds-ink-muted"
        >
        <button
          v-if="said.trim() && !listening"
          type="submit"
          class="h-11 shrink-0 rounded-full bg-ds-primary px-4 text-sm font-bold text-ds-on-primary hover:bg-ds-primary-hover"
        >
          Ask
        </button>
        <button
          v-if="canListen"
          type="button"
          class="orb size-14 shrink-0"
          :class="{ 'is-listening': listening }"
          :aria-pressed="listening"
          :aria-label="listening ? 'Stop listening' : 'Speak instead of typing'"
          @click="listen"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0" /><path d="M12 17v5" /></svg>
        </button>
      </form>
      <p v-if="canListen" class="mt-2 max-w-xl pl-5 text-xs text-ds-ink-muted">
        {{ listening ? 'Listening. Tap the mic again when you are done.' : 'The mic uses your browser\'s speech-to-text.' }}
      </p>

      <div aria-live="polite" class="max-w-xl">
        <template v-if="asked">
          <p class="mt-6 text-base font-semibold">
            {{ reply }}
          </p>
          <ul v-if="suggestions.length" class="rail mt-3">
            <li v-for="t in suggestions" :key="t.slug" class="rail-item">
              <OccasionPostcard :slug="t.slug" :name="t.name" :tagline="t.tagline" :status="t.status" :tokens="t.tokens" />
            </li>
          </ul>
        </template>
      </div>
    </section>

    <section v-if="mood" class="mx-auto mt-10 max-w-5xl scroll-mt-20 px-4" aria-labelledby="mood-heading">
      <h2 id="mood-heading" ref="moodHeading" tabindex="-1" class="font-heading text-[2.125rem] font-extrabold leading-[1.06] tracking-[-0.03em] outline-none">
        {{ mood === 'celebrating' ? 'What are we celebrating?' : 'What kind of escape?' }}
      </h2>
      <ul class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <li v-for="t in inMood(mood)" :key="t.slug">
          <OccasionPostcard :slug="t.slug" :name="t.name" :tagline="t.tagline" :status="t.status" :tokens="t.tokens" tall />
        </li>
      </ul>
      <button type="button" class="mt-5 text-sm font-semibold underline underline-offset-4" @click="mood = null">
        Show every occasion
      </button>
    </section>

    <section v-else id="occasions" class="mx-auto mt-12 max-w-5xl scroll-mt-20 px-4" aria-labelledby="all-heading">
      <h2 id="all-heading" class="sr-only">
        Every occasion
      </h2>
      <div v-for="g in groups" :key="g.mood" class="mt-8 first:mt-0">
        <h3 class="font-heading text-xl font-bold tracking-[-0.01em]">
          {{ g.title }}
        </h3>
        <ul class="rail mt-3">
          <li v-for="t in g.items" :key="t.slug" class="rail-item">
            <OccasionPostcard :slug="t.slug" :name="t.name" :tagline="t.tagline" :status="t.status" :tokens="t.tokens" />
          </li>
        </ul>
      </div>
    </section>

    <section v-if="experiences.length" class="mt-14" aria-labelledby="exp-heading">
      <div class="mx-auto flex max-w-5xl flex-col gap-1 px-4 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 id="exp-heading" class="font-heading text-xl font-bold tracking-[-0.01em]">
          Things to do near Senchi
        </h2>
        <p v-if="!config.bookingOpen" class="text-sm text-ds-ink-muted">
          Booking opens in {{ config.bookingOpensText }}
        </p>
      </div>
      <ul class="mx-auto mt-4 flex max-w-5xl snap-x gap-4 overflow-x-auto px-4 pb-2">
        <li v-for="e in experiences" :key="e.slug" class="w-64 shrink-0 snap-start">
          <NuxtLink :to="`/experiences/${e.slug}`" class="group block rounded-ds-l">
            <div class="relative h-44 overflow-hidden rounded-ds-l bg-ds-calm" aria-hidden="true">
              <svg class="absolute inset-x-0 bottom-0 w-full" height="70" viewBox="0 0 256 70" preserveAspectRatio="none"><path d="M0 30c32 0 32-10 64-10s32 10 64 10 32-10 64-10 32 10 64 10v40H0z" fill="var(--ds-lagoon)" opacity=".85" /><path d="M0 48c32 0 32-8 64-8s32 8 64 8 32-8 64-8 32 8 64 8v22H0z" fill="var(--ds-lagoon-deep)" /></svg>
              <svg class="absolute right-6 top-6" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="var(--ds-sun)" /></svg>
            </div>
            <p class="mt-3 font-bold group-hover:underline">
              {{ e.name }}
            </p>
            <p class="text-sm text-ds-ink-muted">
              {{ e.partnerName }}<template v-if="hours(e.durationMinutes)">, {{ hours(e.durationMinutes) }}</template>
            </p>
            <p v-if="priceLine(e)" class="mt-1 text-sm">
              <span class="font-bold">{{ priceLine(e) }}</span>
            </p>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <section class="mx-auto mt-12 max-w-5xl px-4" aria-labelledby="friends-heading">
      <div class="flex items-center gap-4 rounded-ds-xl bg-ds-ink p-5 text-white sm:max-w-xl">
        <div class="flex shrink-0" aria-hidden="true">
          <span class="size-9 rounded-full border-2 border-ds-ink bg-ds-sun" />
          <span class="-ml-2.5 size-9 rounded-full border-2 border-ds-ink bg-ds-hibiscus" />
          <span class="-ml-2.5 size-9 rounded-full border-2 border-ds-ink bg-ds-lagoon" />
        </div>
        <div>
          <h2 id="friends-heading" class="font-bold">
            Going with friends?
          </h2>
          <p class="mt-0.5 text-sm text-white/80">
            Soon you'll plan together, vote on the stops, and each pay your own share.
          </p>
        </div>
      </div>
    </section>

    <section class="mx-auto mt-14 max-w-5xl px-4 pb-4" aria-labelledby="how-heading">
      <h2 id="how-heading" class="font-heading text-xl font-bold tracking-[-0.01em]">
        How it works
      </h2>
      <ol class="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <li class="rounded-ds-l bg-ds-surface-muted p-5">
          <p class="mb-1 font-bold">1. Tell me the occasion</p>
          <p class="text-ds-ink-muted">Each one comes with a ready plan: transport, the activity and food.</p>
        </li>
        <li class="rounded-ds-l bg-ds-surface-muted p-5">
          <p class="mb-1 font-bold">2. Make it yours</p>
          <p class="text-ds-ink-muted">Pick the date and who's coming, then add or swap anything.</p>
        </li>
        <li class="rounded-ds-l bg-ds-surface-muted p-5">
          <p class="mb-1 font-bold">3. Pay and go</p>
          <p class="text-ds-ink-muted">Mobile money or card. I send your plan and every contact on WhatsApp.</p>
        </li>
      </ol>
      <p v-if="!config.bookingOpen" class="mt-4 text-sm text-ds-ink-muted">
        Booking opens in {{ config.bookingOpensText }}. Join any occasion's list and I'll tell you first.
      </p>
    </section>
  </div>
</template>

<style scoped>
.answer {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  height: 168px;
  padding: 14px;
  text-align: left;
  color: var(--ds-ink);
  border: 2px solid transparent;
  border-radius: var(--ds-radius-xl);
  transition: transform 200ms ease, border-color 200ms ease, background-color 400ms ease;
}
.answer:hover { transform: rotate(0deg) translateY(-2px); }
.answer.is-on { border-color: var(--ds-ink); background: var(--ds-surface-raised); transform: rotate(0deg); }
.orb {
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--ds-radius-pill);
  color: var(--ds-ink);
  background: radial-gradient(circle at 35% 30%, #fbe3b0 0%, var(--ds-sun) 42%, var(--ds-mango) 100%);
  box-shadow: 0 0 0 6px rgb(242 179 61 / 0.22);
}
.orb.is-listening { animation: halo 1.4s ease-in-out infinite; }
@keyframes halo {
  0%, 100% { box-shadow: 0 0 0 6px rgb(242 179 61 / 0.25), 0 0 0 14px rgb(242 179 61 / 0.10); }
  50% { box-shadow: 0 0 0 10px rgb(242 179 61 / 0.32), 0 0 0 22px rgb(242 179 61 / 0.14); }
}
/* One card per row on phones, the next peeking in; a grid from tablets up */
.rail {
  display: flex;
  gap: 12px;
  margin: 0 -1rem;
  padding: 0 1rem 4px;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding: 0 1rem;
  scrollbar-width: none;
}
.rail::-webkit-scrollbar { display: none; }
.rail-item { flex: 0 0 78%; scroll-snap-align: start; }
@media (min-width: 640px) {
  .rail { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; padding: 0; overflow: visible; }
  .rail-item { flex: none; }
}
@media (min-width: 1024px) {
  .rail { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .answer, .answer:hover, .answer.is-on { transition: none; transform: none; }
  .orb.is-listening { animation: none; }
}
</style>
