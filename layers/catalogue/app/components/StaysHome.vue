<script setup lang="ts">
/**
 * The Stays door (#196): "When are you coming?" with tap answers (no form),
 * nights and who, then the published stays priced for that by the quote
 * engine (GET /api/stays), each with what's open on each day of the stay
 * (#201). Keep any of those, on the day you want, and Make it a trip opens
 * the planner on "A stay by the Volta" with the stay and the kept stops on
 * their days. Nothing is held or booked here.
 */
import type { WhenChoice } from '../../shared/utils/stayDates'

interface Photo { src: string, alt: string, credit?: string }
interface StayResult {
  slug: string
  name: string
  partnerName: string
  photo: Photo | null
  guestPricePesewas: number | null
  priceBasis: string
  amountPesewas: number | null
  unitLabel: string
  note: string | null
  availability: 'open' | 'closed' | 'full' | 'on_request' | 'too_short'
  /** Too few nights for this arrival day: the nights it takes (#215) */
  minNights?: number | null
  /** How many it suits when fewer than it sleeps: the studio, best for one (#214) */
  bestFor?: number | null
  /** All its rooms together sleep fewer than the group, whatever the date (#210) */
  tooSmall?: boolean
  sleepsUpTo?: number | null
}
interface Fit {
  slug: string
  name: string
  kind: string
  partnerName: string
  photo: Photo | null
  /** Each day of the stay it's open, 0 (arrival) to nights (the day you leave), #201 */
  days: Array<{ day: number, date: string, startTimes: string[], availability: 'open' | 'on_request' }>
}
interface StaysReply { date: string, nights: number, guests: number, stays: StayResult[], fits: Fit[] }

const TRIP_THEME = 'stay-by-the-volta'
const today = new Date().toISOString().slice(0, 10)
const tomorrow = addDays(today, 1)
const latest = addDays(today, 548)

const when = ref<WhenChoice | 'pick'>('this-weekend')
const picked = ref(arrivalFor('this-weekend', today))
const arrival = computed(() => when.value === 'pick' ? picked.value : arrivalFor(when.value, today))
const nights = ref(1)
const guests = ref(2)
const setNights = (n: number) => { nights.value = Math.min(Math.max(n, 1), 14) }
const setGuests = (n: number) => { guests.value = Math.min(Math.max(n, 1), 10) }
function choose(c: WhenChoice | 'pick') {
  if (c === 'pick') picked.value = arrival.value
  when.value = c
}
const validArrival = computed(() => arrival.value >= tomorrow && arrival.value <= latest)

/* Asked in the browser, after the page loads, and again 250 ms after a change */
const data = ref<StaysReply | null>(null)
const failed = ref(false)
async function load() {
  if (!validArrival.value) return
  try {
    data.value = await $fetch<StaysReply>('/api/stays', { query: { date: arrival.value, nights: nights.value, guests: guests.value } })
    failed.value = false
  }
  catch {
    failed.value = true
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
watch([arrival, nights, guests], () => {
  clearTimeout(timer)
  timer = setTimeout(load, 250)
})
onMounted(load)

const range = computed(() => stayRange(arrival.value, nights.value))
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
const firstDay = computed(() => weekdayOf(arrival.value))
const about = useApproxPrice()

/* What the guest keeps, and on which day (#201): slug → day, shared by every stay card */
const kept = ref<Record<string, number>>({})
const keptCount = computed(() => Object.keys(kept.value).length)
const isKept = (slug: string, day: number) => kept.value[slug] === day
function toggle(slug: string, day: number) {
  const next = { ...kept.value }
  // One day each: keeping it on another day moves it there
  if (next[slug] === day) delete next[slug]
  else next[slug] = day
  kept.value = next
}
// Drop what's no longer open on its day after a change of dates
watch(() => data.value, (d) => {
  if (!d) return
  kept.value = Object.fromEntries(Object.entries(kept.value).filter(([slug, day]) => d.fits.some(f => f.slug === slug && f.days.some(x => x.day === day))))
})
/** The days of the stay with something open, each with what's open */
const fitDays = computed(() => {
  const d = data.value
  if (!d) return []
  return Array.from({ length: d.nights + 1 }, (_, day) => ({
    day,
    label: day === d.nights ? `${weekdayOf(addDays(d.date, day))}, the day you leave` : weekdayOf(addDays(d.date, day)),
    fits: d.fits.flatMap(f => f.days.filter(x => x.day === day).map(x => ({ slug: f.slug, label: x.startTimes.length ? `${f.name}, ${x.startTimes[0]}` : f.name })))
  })).filter(g => g.fits.length)
})

const tripLink = (stay: StayResult) => ({
  path: `/plan/${TRIP_THEME}`,
  query: { stay: stay.slug, ...(keptCount.value ? { with: Object.entries(kept.value).map(([slug, day]) => day ? `${slug}@${day}` : slug).join(',') } : {}), date: arrival.value, nights: String(nights.value), guests: String(guests.value) }
})
const priceText = (s: StayResult) => s.amountPesewas != null
  ? `${formatCedis(s.amountPesewas)} for ${nights.value === 1 ? '1 night' : `${nights.value} nights`}, ${guests.value === 1 ? 'just you' : `${guests.value} of you`}`
  : s.note ?? 'Price to confirm'
const unavailable = (s: StayResult) => s.availability === 'closed' || s.availability === 'full' || s.availability === 'too_short'
const WORDS = ['no one', 'one', 'two', 'three', 'four', 'five', 'six']
const word = (n: number) => WORDS[n] ?? String(n)
</script>

<template>
  <div>
    <section class="mx-auto max-w-5xl px-4 pt-8 sm:pt-14" aria-labelledby="stays-heading">
      <p class="text-sm text-ds-ink-muted">
        Senchi and the Volta, Ghana
      </p>
      <h1 id="stays-heading" class="mt-3 max-w-xl font-heading text-[2.625rem] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-6xl">
        When are you coming?
      </h1>
      <p class="mt-3 max-w-xl text-base text-ds-ink-muted">
        Tap one and I'll show what's free by the lake.
      </p>

      <div class="mt-5 flex flex-wrap gap-2" role="group" aria-label="When">
        <button v-for="c in ([['this-weekend', 'This weekend'], ['next-weekend', 'Next weekend'], ['midweek', 'Midweek'], ['pick', 'Pick a date']] as const)" :key="c[0]" type="button" class="chip" :aria-pressed="when === c[0]" @click="choose(c[0])">
          {{ c[1] }}
        </button>
      </div>
      <div v-if="when === 'pick'" class="mt-3">
        <label for="stay-date" class="text-sm font-bold">Arriving on</label>
        <input id="stay-date" v-model="picked" type="date" :min="tomorrow" :max="latest" class="mt-1 block h-12 rounded-ds-m border border-ds-line bg-white px-3 text-base">
        <p v-if="!validArrival" class="mt-1 text-sm font-semibold text-ds-danger" role="alert">Pick a day from tomorrow, up to 18 months ahead.</p>
      </div>

      <div class="mt-4 grid max-w-xl grid-cols-2 gap-3">
        <div class="stepper">
          <p id="nights-l" class="text-[0.8125rem] text-ds-ink-muted">Nights</p>
          <div class="flex items-center justify-between gap-2" role="group" aria-labelledby="nights-l">
            <button type="button" class="step" :disabled="nights <= 1" aria-label="One night fewer" @click="setNights(nights - 1)">−</button>
            <span class="text-lg font-extrabold tabular-nums" aria-live="polite">{{ nights }}</span>
            <button type="button" class="step" :disabled="nights >= 14" aria-label="One night more" @click="setNights(nights + 1)">+</button>
          </div>
        </div>
        <div class="stepper">
          <p id="who-l" class="text-[0.8125rem] text-ds-ink-muted">Who</p>
          <div class="flex items-center justify-between gap-2" role="group" aria-labelledby="who-l">
            <button type="button" class="step" :disabled="guests <= 1" aria-label="One person fewer" @click="setGuests(guests - 1)">−</button>
            <span class="text-lg font-extrabold tabular-nums" aria-live="polite">{{ guests }}<span class="sr-only"> {{ guests === 1 ? 'person' : 'people' }}</span></span>
            <button type="button" class="step" :disabled="guests >= 10" aria-label="One person more" @click="setGuests(guests + 1)">+</button>
          </div>
        </div>
      </div>
    </section>

    <section class="mx-auto mt-10 max-w-5xl px-4" aria-labelledby="free-heading" aria-live="polite">
      <h2 id="free-heading" class="font-heading text-xl font-bold tracking-[-0.01em]">
        {{ range }}
      </h2>
      <p v-if="failed" class="mt-2 text-sm font-semibold text-ds-danger">I couldn't check what's free just now. Check your connection and try again.</p>
      <p v-else-if="!data" class="mt-2 text-sm text-ds-ink-muted">Checking what's free…</p>
      <template v-else-if="data">
        <div v-if="!data.stays.length" class="mt-3 max-w-xl rounded-ds-xl bg-ds-surface-muted p-5">
          <p class="font-bold">I'm still signing lodges up.</p>
          <p class="mt-1 text-sm text-ds-ink-muted">Tell me your dates and I'll find you somewhere by the lake. Coming for the day? <NuxtLink to="/" class="font-semibold text-ds-ink underline underline-offset-2">See experiences</NuxtLink>.</p>
          <AskWhatsApp class="mt-4" />
        </div>
        <template v-else>
          <p class="mt-1 text-sm text-ds-ink-muted">
            Each stay shows what's open each day you're here. Keep what you like, then make it a trip.
          </p>
          <ul class="mt-4 grid gap-4 sm:grid-cols-2">
            <li v-for="s in data.stays" :key="s.slug" class="stay" :class="{ 'is-off': unavailable(s) }">
              <div class="relative aspect-[16/9] bg-ds-surface-muted">
                <ProductPhoto :photo="s.photo" sizes="(min-width: 640px) 30rem, 100vw" decorative>
                  <svg class="absolute inset-x-0 bottom-0 w-full" height="60" viewBox="0 0 358 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 26c44 0 44-10 89-10s45 10 90 10 44-10 89-10 45 10 90 10v34H0z" fill="var(--ds-lagoon-deep)" /></svg>
                </ProductPhoto>
              </div>
              <div class="p-4">
                <h3 class="text-lg font-extrabold">
                  <NuxtLink :to="`/experiences/${s.slug}`" class="hover:underline">{{ s.name }}</NuxtLink>
                </h3>
                <p class="text-sm text-ds-ink-muted">{{ s.partnerName }}</p>
                <p v-if="unavailable(s) && s.tooSmall" class="mt-2 text-sm font-semibold text-ds-danger">Sleeps {{ s.sleepsUpTo === 1 ? 'one' : `up to ${s.sleepsUpTo}` }}, so it can't take {{ guests }} of you.</p>
                <div v-else-if="s.availability === 'too_short' && s.minNights" class="mt-2">
                  <p class="text-sm font-semibold">{{ s.note }}.</p>
                  <button type="button" class="mt-2 rounded-full bg-ds-primary px-4 py-2 text-sm font-bold text-ds-on-primary hover:bg-ds-primary-hover" @click="setNights(s.minNights)">Make it {{ s.minNights }} nights</button>
                </div>
                <p v-else-if="unavailable(s)" class="mt-2 text-sm font-semibold text-ds-danger">{{ s.availability === 'full' ? 'Full' : 'Not open' }} {{ nights === 1 ? `on ${firstDay}` : 'on one of these nights' }}. Try other dates.</p>
                <p v-else class="mt-2 text-[0.9375rem] font-bold">
                  {{ priceText(s) }}<span v-if="about(s.amountPesewas)" class="font-normal text-ds-ink-muted"> ({{ about(s.amountPesewas) }})</span>
                </p>
                <p v-if="!unavailable(s) && s.bestFor && guests > s.bestFor" class="mt-1 text-sm text-ds-ink-muted">Best for {{ word(s.bestFor) }}, tight for {{ word(guests) }}.</p>
                <template v-if="!unavailable(s)">
                  <div v-for="g in fitDays" :key="g.day" class="mt-4">
                    <p class="text-sm font-bold">Open on {{ g.label }}</p>
                    <ul class="mt-2 flex flex-wrap gap-2">
                      <li v-for="f in g.fits" :key="f.slug">
                        <button type="button" class="fit" :aria-pressed="isKept(f.slug, g.day)" @click="toggle(f.slug, g.day)">
                          <span class="fit-mark" aria-hidden="true">
                            <svg v-if="isKept(f.slug, g.day)" width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
                            <svg v-else width="12" height="12" viewBox="0 0 12 12"><path d="M6 2.5v7M2.5 6h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
                          </span>
                          {{ f.label }}
                        </button>
                      </li>
                    </ul>
                  </div>
                </template>
                <NuxtLink v-if="!unavailable(s)" :to="tripLink(s)" class="trip">
                  Make it a trip<template v-if="keptCount"> with {{ keptCount === 1 ? '1 thing' : `${keptCount} things` }}</template>
                </NuxtLink>
              </div>
            </li>
          </ul>
        </template>
      </template>
    </section>
  </div>
</template>

<style scoped>
.chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised, #fff); font-size: 0.9375rem; font-weight: 700; color: var(--ds-ink); }
.chip[aria-pressed="true"] { border-color: transparent; background: var(--ds-ink); color: #fff; }
.stepper { padding: 0.75rem 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); }
.step { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border: 1px solid var(--ds-line); border-radius: 999px; background: #fff; font-size: 1.25rem; font-weight: 700; line-height: 1; }
.step:disabled { opacity: 0.4; }
.stay { overflow: hidden; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-xl); background: #fff; }
.stay.is-off { opacity: 0.75; }
.fit { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; padding: 0 0.875rem 0 0.5rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.875rem; font-weight: 600; color: var(--ds-ink); text-align: left; }
.fit[aria-pressed="true"] { border-color: var(--ds-lagoon-deep); background: #fff; }
.fit-mark { display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 999px; background: #fff; color: var(--ds-ink); }
.fit[aria-pressed="true"] .fit-mark { background: var(--ds-lagoon-deep); color: #fff; }
.trip { display: flex; align-items: center; justify-content: center; min-height: 3rem; margin-top: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: #fff; font-weight: 700; }
</style>
