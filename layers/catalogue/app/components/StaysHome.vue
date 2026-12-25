<script setup lang="ts">
/**
 * The Stays door (#196): "When are you coming?" with tap answers (no form),
 * nights and who, then the published stays priced for that by the quote
 * engine (GET /api/stays), as cards four to a row (#226). A card opens the
 * stay's listing (#227) with the same dates and group, where the guest books
 * the stay on its own or keeps things to do around it. Nothing is held or
 * booked here.
 */
import type { WhenChoice } from '../../shared/utils/stayDates'

interface Photo { src: string, alt: string, credit?: string }
interface StayResult {
  photos?: Photo[]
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

const today = new Date().toISOString().slice(0, 10)
const words = useBookingWords().value
/** The first day a stay can start, from System → Bookings (#858): today unless a sys-admin moves it */
const earliest = addDays(today, words.earliestDays ?? 0)
const earliestWords = earliest === today ? 'today' : earliest === addDays(today, 1) ? 'tomorrow' : formatDate(new Date(`${earliest}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** How far ahead stays can be booked (System → Bookings, #657) */
const horizonDays = words.horizonDays
const latest = addDays(today, horizonDays)

const when = ref<WhenChoice>('this-weekend')
/** A date the guest picked in the calendar; null while a preset is the answer (#824) */
const picked = ref<string | null>(null)
const arrival = computed(() => picked.value ?? arrivalFor(when.value, today, earliest))
const nights = ref(1)
const guests = ref(2)
const setNights = (n: number) => { nights.value = Math.min(Math.max(n, 1), 14) }
const setGuests = (n: number) => { guests.value = Math.min(Math.max(n, 1), 10) }
/*
 * Pick a date is the fourth chip itself: the date field sits over it, so one tap opens the calendar (#257, under the
 * chip, #292) and nothing else appears. Cancelling leaves the chip as it was; a chosen day turns it into "Arriving on
 * Sat 14 Mar", pressed, which opens the calendar again on that day. A preset tapped again puts "Pick a date" back (#824)
 */
const dateInput = ref<HTMLInputElement | null>(null)
function choose(c: WhenChoice) {
  when.value = c
  picked.value = null
}
function pickedDay(e: Event) {
  const v = (e.target as HTMLInputElement).value
  picked.value = v || null
}
/** The chip's words once a day is picked: "Arriving on" over "Sat 14 Mar" on a phone, on one line from sm up */
const pickedWords = computed(() => picked.value ? formatDate(new Date(`${picked.value}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
const validArrival = computed(() => arrival.value >= earliest && arrival.value <= latest)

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
// The first row renders straight away; the rest when the guest scrolls near
// them or taps "Show all", so a phone never spends one long stretch drawing
// cards nobody has reached (#239, #259). Drawing them at idle landed a 280 ms
// task inside the page's first seconds on slow phones.
const allShown = ref(false)
const shownStays = computed(() => allShown.value ? data.value?.stays ?? [] : (data.value?.stays ?? []).slice(0, 4))
const hiddenCount = computed(() => allShown.value ? 0 : Math.max(0, (data.value?.stays.length ?? 0) - 4))
const moreMarker = ref<HTMLElement | null>(null)
let nearObserver: IntersectionObserver | undefined
let stopWatching = () => {}
watch(moreMarker, (el) => {
  stopWatching()
  if (!el) return
  if (typeof IntersectionObserver === 'undefined') {
    allShown.value = true
    return
  }
  // Only once the guest scrolls, and while the marker is still below the
  // screen, so the cards are ready before they're seen and nothing on screen moves
  const start = () => {
    nearObserver = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) {
        allShown.value = true
        stopWatching()
      }
    }, { rootMargin: '0px 0px 400px 0px' })
    nearObserver.observe(el)
  }
  window.addEventListener('scroll', start, { once: true, passive: true })
  stopWatching = () => {
    window.removeEventListener('scroll', start)
    nearObserver?.disconnect()
  }
})
onBeforeUnmount(() => stopWatching())
let timer: ReturnType<typeof setTimeout> | undefined
watch([arrival, nights, guests], () => {
  clearTimeout(timer)
  timer = setTimeout(load, 250)
})
onMounted(load)

const range = computed(() => stayRange(arrival.value, nights.value))
const weekdayOf = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', timeZone: 'UTC' })
const firstDay = computed(() => weekdayOf(arrival.value))

/** The listing (#227), carrying the dates and group so its price matches the card */
const listingLink = (stay: StayResult) => ({ path: `/stays/${stay.slug}`, query: { date: arrival.value, nights: String(nights.value), guests: String(guests.value) } })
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
        Tap one and I'll show what's free.
      </p>

      <!-- Three chips on a phone (Midweek from sm up), so they stay on one row; the last is Pick a date or the day picked (#824) -->
      <div class="when-row mt-5" role="group" aria-label="When">
        <button v-for="c in ([['this-weekend', 'This weekend'], ['next-weekend', 'Next weekend'], ['midweek', 'Midweek']] as const)" :key="c[0]" type="button" class="chip" :class="{ 'hidden sm:inline-flex': c[0] === 'midweek' }" :aria-pressed="!picked && when === c[0]" @click="choose(c[0])">
          {{ c[1] }}
        </button>
        <label class="chip chip-date" :class="{ 'chip-date-on': picked }">
          <span v-if="picked" class="chip-words"><span class="chip-on">Arriving on</span><span>{{ pickedWords }}</span></span>
          <span v-else>Pick a date</span>
          <input id="stay-date" ref="dateInput" :value="picked ?? ''" type="date" :min="earliest" :max="latest" class="chip-input" aria-label="Arriving on" @click="openDatePicker($event.target, $event)" @input="pickedDay" @change="pickedDay">
        </label>
      </div>
      <p v-if="!validArrival" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">Pick a day from {{ earliestWords }}, up to {{ aheadWords(horizonDays) }} ahead.</p>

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
      <template v-else-if="!data">
        <p class="mt-2 text-sm text-ds-ink-muted">Checking what's free…</p>
        <!-- Room for the first row while the stays load, so nothing below jumps when they arrive (#243) -->
        <ul class="stay-grid mt-5" aria-hidden="true">
          <li v-for="i in 4" :key="i" class="ghost"><div class="ghost-photo" /></li>
        </ul>
      </template>
      <template v-else-if="data">
        <div v-if="!data.stays.length" class="mt-3 max-w-xl rounded-ds-xl bg-ds-surface-muted p-5">
          <p class="font-bold">I'm still signing lodges up.</p>
          <p class="mt-1 text-sm text-ds-ink-muted">Tell me your dates and I'll find you somewhere to stay. Coming for the day? <NuxtLink to="/" class="font-semibold text-ds-ink underline underline-offset-2">See experiences</NuxtLink>.</p>
          <AskWhatsApp class="mt-4" />
        </div>
        <template v-else>
          <p class="mt-1 text-sm text-ds-ink-muted">
            Tap a stay to see it, then book it on its own or plan things to do around it.
          </p>
          <!-- Four to a row on laptops, three on tablets, two on large phones (#226) -->
          <!-- The placeholders stay until the cards' code has loaded, so nothing below jumps (#243) -->
          <Suspense>
            <ul class="stay-grid mt-5">
              <LazyStayCard v-for="s in shownStays" :key="s.slug" :stay="s" :to="listingLink(s)" :nights="nights" :guests="guests" :first-day="firstDay" @nights="setNights" />
            </ul>
            <template #fallback>
              <ul class="stay-grid mt-5" aria-hidden="true">
                <li v-for="i in 4" :key="i" class="ghost"><div class="ghost-photo" /></li>
              </ul>
            </template>
          </Suspense>
          <!-- The rest appear as the guest scrolls near; the button is for keyboards and screen readers (#259) -->
          <div v-if="hiddenCount" ref="moreMarker" class="mt-5">
            <button type="button" class="rounded-full border border-ds-line-strong bg-ds-surface-raised px-4 py-2 text-sm font-semibold" @click="allShown = true">
              Show all {{ hiddenCount + 4 }} stays
            </button>
          </div>
        </template>
      </template>
    </section>
  </div>
</template>

<style scoped>
.ghost { padding-bottom: 6rem; }
.ghost-photo { aspect-ratio: 1 / 1; border-radius: var(--ds-radius-xl); background: var(--ds-surface-muted); }
.stay-grid { display: grid; gap: 1.75rem 1.25rem; grid-template-columns: 1fr; }
@media (min-width: 480px) { .stay-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 768px) { .stay-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (min-width: 1024px) { .stay-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
.chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised, #fff); font-size: 0.9375rem; font-weight: 700; color: var(--ds-ink); }
.chip[aria-pressed="true"] { border-color: transparent; background: var(--ds-ink); color: #fff; }
/* The date chip: the field covers it, so the tap lands on the field and the calendar opens under the chip (#824) */
.when-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; }
.when-row .chip { padding: 0 0.5rem; font-size: 0.875rem; white-space: nowrap; }
@media (min-width: 640px) { .when-row { display: flex; flex-wrap: wrap; } .when-row .chip { padding: 0 1rem; font-size: 0.9375rem; } }
.chip-date { position: relative; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
.chip-date-on { border-color: transparent; background: var(--ds-ink); color: #fff; }
.chip-date:focus-within { outline: 2px solid var(--ds-ink); outline-offset: 2px; }
.chip-input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; border: 0; background: transparent; color: transparent; }
.chip-words { display: flex; flex-direction: column; align-items: center; line-height: 1.15; padding: 0.35rem 0; }
.chip-on { font-size: 0.8125rem; font-weight: 500; opacity: 0.85; }
@media (min-width: 640px) { .chip-words { flex-direction: row; gap: 0.3em; } }
.stepper { padding: 0.75rem 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); }
.step { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border: 1px solid var(--ds-line); border-radius: 999px; background: #fff; font-size: 1.25rem; font-weight: 700; line-height: 1; }
.step:disabled { opacity: 0.4; }
</style>
