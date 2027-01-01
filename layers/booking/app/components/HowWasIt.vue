<script setup lang="ts">
/**
 * How was it? on the booking page (#742, D334): once the trip is over, stars
 * for each stop and a few words if they like. The server says when it's open
 * and which stops were theirs. Stars are radio buttons, so a keyboard and a
 * screen reader rate as easily as a thumb. Guest page: no Nuxt UI.
 */
import { MAX_WORDS, starsWords, type WordsState } from '../../shared/utils/ratings'

interface Stop { product: string, label: string, stars: number | null, words: string | null, wordsState: WordsState }
interface Ratings { open: boolean, until: string, minRatings: number, stops: Stop[], google: { url: string, host: string } | null }
const props = defineProps<{ code: string, token: string }>()

const data = ref<Ratings | null>(null)
const mine = ref<Record<string, { stars: number | null, words: string }>>({})
function take(r: Ratings | null) {
  data.value = r
  mine.value = Object.fromEntries((r?.stops ?? []).map(s => [s.product, { stars: s.stars, words: s.words ?? '' }]))
}
// With the page, so the card doesn't push the day down when it arrives
const { data: first } = await useFetch<Ratings>(`/api/bookings/${props.code}/ratings`, { query: { token: props.token }, key: `ratings-${props.code}` })
take(first.value ?? null)

const id = useId()
const changed = computed(() => (data.value?.stops ?? []).filter((s) => {
  const m = mine.value[s.product]
  return !!m?.stars && (m.stars !== s.stars || m.words.trim() !== (s.words ?? ''))
}))
const rated = computed(() => (data.value?.stops ?? []).some(s => s.stars))
const saving = ref(false)
const said = ref<string | null>(null)
const problem = ref<string | null>(null)
async function send() {
  if (!changed.value.length) return
  saving.value = true
  problem.value = null
  said.value = null
  try {
    // What they typed on the other stops stays as it was
    const typing = { ...mine.value }
    const sent = new Set(changed.value.map(s => s.product))
    take(await $fetch<Ratings>(`/api/bookings/${props.code}/ratings`, { method: 'POST', body: { token: props.token, ratings: changed.value.map(s => ({ product: s.product, stars: mine.value[s.product]!.stars, words: mine.value[s.product]!.words.trim() || null })) } }))
    for (const [k, v] of Object.entries(typing)) if (!sent.has(k) && mine.value[k]) mine.value[k] = v
    said.value = 'Thank you, I\'ve got it. You can change it here until the time runs out.'
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string }, statusCode?: number }
    problem.value = err.statusCode ? (err.data?.statusMessage ?? 'I couldn\'t save that just now. Try again.') : 'No signal. Try again when you\'re back online.'
  }
  finally {
    saving.value = false
  }
}
const until = computed(() => data.value ? formatDate(new Date(`${data.value.until}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '')
const WORDS: Record<WordsState, string | null> = { none: null, waiting: 'A person reads your words before they show.', shown: 'Your words can show on its page.', private: 'Your host has read your words and kept them off the page.' }
</script>

<template>
  <section v-if="data?.open && data.stops.length" class="hw" :aria-labelledby="`${id}-h`">
    <h2 :id="`${id}-h`" class="text-lg font-extrabold leading-snug">How was it?</h2>
    <p class="mt-0.5 text-sm">Rate each stop, good or bad. It helps whoever goes next, and your name never shows.</p>
    <form class="mt-3 space-y-4" @submit.prevent="send">
      <div v-for="(s, i) in data.stops" :key="s.product" class="hw-stop">
        <fieldset>
          <legend class="font-bold">{{ s.label }}</legend>
          <div class="hw-stars">
            <label v-for="n in 5" :key="n" class="hw-star" :class="{ 'is-on': (mine[s.product]?.stars ?? 0) >= n }">
              <input v-model="mine[s.product]!.stars" type="radio" class="sr-only" :name="`${id}-${i}`" :value="n">
              <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" /></svg>
              <span class="sr-only">{{ starsWords(n) }}</span>
            </label>
          </div>
        </fieldset>
        <template v-if="mine[s.product]?.stars">
          <label :for="`${id}-w${i}`" class="mt-2 block text-sm font-semibold">A few words, if you like</label>
          <textarea :id="`${id}-w${i}`" v-model="mine[s.product]!.words" class="hw-words" rows="2" :maxlength="MAX_WORDS" :aria-describedby="`${id}-n${i}`" />
          <p :id="`${id}-n${i}`" class="text-[0.8125rem] text-theme-muted">{{ (s.words && mine[s.product]!.words.trim() === s.words && WORDS[s.wordsState]) || 'Leave out names and numbers. A person reads your words before they show.' }}</p>
        </template>
      </div>
      <button type="submit" class="hw-btn" :disabled="saving || !changed.length">{{ saving ? 'Sending…' : rated ? 'Save my changes' : 'Send my rating' }}</button>
    </form>
    <p v-if="said" class="mt-2 text-sm font-semibold" role="status">{{ said }}</p>
    <p v-if="problem" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    <div v-if="data.google" class="hw-more">
      <p class="font-bold">One more step, if you like</p>
      <p class="mt-0.5 text-sm">Tell people looking on Google about {{ data.google.host }} too. You write it there yourself, in your own name: I send Google nothing.</p>
      <a :href="data.google.url" target="_blank" rel="noopener noreferrer nofollow" referrerpolicy="no-referrer" class="hw-link">Review {{ data.google.host }} on Google<span class="sr-only"> (opens a new tab)</span></a>
    </div>
    <p class="mt-3 text-[0.8125rem] text-theme-muted">Open until {{ until }}. Everyone sees a stop's average, on its page and in our lists, once {{ data.minRatings }} bookings have rated it. It moves a few ratings at a time, so yours is hard to pick out.</p>
  </section>
</template>

<style scoped>
.hw { padding: 1rem; border: 2px solid var(--theme-accent); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); }
.hw-stop + .hw-stop { padding-top: 1rem; border-top: 1px solid var(--ds-line); }
.hw-stars { display: flex; margin-left: -0.5rem; }
.hw-star { position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; cursor: pointer; color: var(--ds-ink-muted); }
.hw-star svg { fill: none; }
.hw-star.is-on { color: var(--ds-ink); }
.hw-star.is-on svg { fill: var(--ds-sun); }
.hw-star:has(:focus-visible) { outline: 3px solid var(--ds-focus); outline-offset: -2px; }
.hw-words { display: block; width: 100%; margin-top: 0.25rem; padding: 0.625rem 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 12px; background: #fff; color: var(--ds-ink); font-size: 1rem; }
.hw-words:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 1px; }
.hw-btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3.25rem; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 800; }
.hw-more { margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--ds-line); }
.hw-link { display: flex; align-items: center; justify-content: center; min-height: 3rem; margin-top: 0.625rem; padding: 0.5rem 1rem; border: 2px solid var(--ds-ink); border-radius: 999px; color: var(--ds-ink); font-weight: 800; text-align: center; }
.hw-link:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.hw-btn:disabled { opacity: 0.7; }
</style>
