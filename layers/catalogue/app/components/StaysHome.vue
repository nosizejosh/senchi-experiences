<script setup lang="ts">
/**
 * The Stays door, /stays (#196, #1270, D470): "Where to, and when?", answered in
 * one box that opens the Where and when sheet (#827, D352), then the published stays priced
 * for that by the quote engine (GET /api/stays), as cards four to a row (#226). A card opens the
 * stay's listing (#227) with the same dates and group, where the guest books
 * the stay on its own or keeps things to do around it. Nothing is held or
 * booked here.
 *
 * With a place chosen, the stays gather by town, nearest first, with the road
 * between towns, and one row of filters. All of that is worked out on the
 * phone from what every stay says of itself, so the place is never sent.
 */
import type { StayBand, StayFeel } from '../../shared/utils/staySuggest'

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
  /** For adults only (#866, D375) */
  adultsOnly?: boolean
  /** Where it is, and what it is like (#1270) */
  place?: { lat: number, lng: number } | null
  town?: string | null
  band?: StayBand | null
  feel?: StayFeel[]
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
interface StaysReply { date: string, nights: number, guests: number, stays: StayResult[], fits: Fit[], /** No one stay fits: rooms of one place put together (#867) */ together?: { rooms: RoomTogether[], amountPesewas: number, sleeps: number, onRequest: boolean } | null }

/** The first and the last day people can book from (System → Bookings, #657, #858), kept true while the page stays open (#863) */
const words = useBookingWords().value
const { earliest, latest } = useBookableDays()

/* This weekend for two until the guest says otherwise; what they choose goes in the address, so Back and a reload keep it */
const route = useRoute()
const thisWeekend = () => quickAnswers({ earliest: earliest.value, latest: latest.value, weekend: words.weekendNights, midweek: words.midweekNights })[0]!.options[0]!
const asked = stayRangeFrom(route.query, { earliest: earliest.value, latest: latest.value })
const when = ref<WhenWho>({ ...asked ?? thisWeekend(), ...whoFrom(route.query) })
const arrival = computed(() => when.value.date)
const nights = computed(() => when.value.nights)
const guests = computed(() => guestsOf(when.value))
const setNights = (n: number) => chose({ ...when.value, nights: Math.min(Math.max(n, 1), STAY_NIGHTS_MOST) })
/** The guest picked these nights, here or in the address; until then this weekend stands for them */
let picked = !!asked
function chose(v: WhenWho) {
  when.value = v
  picked = true
  gone.value = null
  void navigateTo({ path: route.path, query: { ...route.query, children: undefined, cot: undefined, date: v.date, nights: String(v.nights), ...whoQuery(v) } }, { replace: true })
}

/* The day they had can't be booked any more (#863): their nights move to the first that can, and I say so; a weekend nobody picked just moves on */
const gone = ref<string | null>(null)
watch(earliest, (first) => {
  const m = movedOn(when.value, first)
  if (!m) return
  if (!picked) when.value = { ...when.value, ...thisWeekend() }
  else {
    chose({ ...when.value, ...m.range })
    gone.value = m.note
  }
})

/* Asked in the browser, after the page loads, and again 250 ms after a change */
const data = ref<StaysReply | null>(null)
const failed = ref(false)
async function load() {
  try {
    data.value = await $fetch<StaysReply>('/api/stays', { query: { date: arrival.value, nights: nights.value, guests: guests.value, ...(when.value.children ? { children: when.value.children } : {}) } })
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
/* Children coming (#866, D375): the stays for adults only are left out, and I say so */
const fitting = computed(() => (data.value?.stays ?? []).filter(s => takesChildren(s, littleOnes(when.value))))
const leftOut = computed(() => (data.value?.stays ?? []).filter(s => !fitting.value.includes(s)).map(s => s.name))
const leftOutWords = computed(() => !leftOut.value.length ? null : leftOut.value.length > 1 ? `I've left out ${leftOut.value.length} stays: they're for adults only.` : `I've left out ${leftOut.value[0]}: it's for adults only.`)

/* Where they are going and starting from (#1270, D470), on this phone only */
const { to, from, setTo } = useTrip()
const rules = await usePlannerRules()
const road = computed(() => rules.value.road)
const slugs = () => fitting.value.filter(s => s.place).map(s => s.slug)
/** By the real road from where they start, where a map company is chosen. Around where they are going it is always our own estimate: To is never sent (D470) */
const known = useRoadTimes(from, slugs, () => rules.value.places)
const lineOf = (s: StayResult) => travelLine(s, to.value, from.value, road.value, { from: known.value })
/** Everywhere: nearest the guest first, once I know where they start */
const sorted = computed(() => from.value ? byTravel(fitting.value, from.value, road.value, known.value) : fitting.value)

/* The filters: a filter with nothing behind it is left out, never shown to do nothing */
const reach = ref<number | null>(null)
const spend = ref<StayBand | ''>('')
const feel = ref<StayFeel | ''>('')
watch(to, () => { reach.value = null })
const liked = computed(() => fitting.value.filter(s => (!spend.value || s.band === spend.value) && (!feel.value || s.feel?.includes(feel.value))))
/** As near as has something free, until they say how far */
const free = computed(() => fitting.value.filter(s => s.availability === 'open' || s.availability === 'on_request'))
const within = computed(() => reach.value ?? (to.value ? reachFor(free.value.length ? free.value : fitting.value, to.value, road.value) : road.value.reachMinutes))
const bands = computed(() => STAY_BANDS.filter(b => fitting.value.some(s => s.band === b.value)))
const feels = computed(() => STAY_FEELS.filter(f => fitting.value.some(s => s.feel?.includes(f.value))))
const near = computed(() => to.value ? staysByTown(liked.value, to.value, road.value, within.value) : null)
const none = computed(() => to.value && near.value && !near.value.towns.length ? nearestStays(fitting.value, to.value, road.value) : null)
const filtered = computed(() => !!spend.value || !!feel.value)
const clear = () => { spend.value = ''; feel.value = ''; reach.value = null }
/** How far a town is for them: "about 1 h 50 from Accra" */
function fromStart(t: TownStays<StayResult>): string | null {
  if (!from.value) return null
  const m = Math.min(...t.stays.map(s => roadTo(s, from.value!, road.value, known.value) ?? Infinity))
  return Number.isFinite(m) && shownMinutes(m) > 0 ? `${travelWords(m)} ${fromWords(from.value)}` : null
}
const townTitle = (t: TownStays<StayResult>) => t.own ? `In ${t.town}` : shownMinutes(t.minutes) === 0 ? `Right by ${to.value!.name}${t.town ? `, in ${t.town}` : ''}` : `${reachWords(t.minutes)} ${shownMinutes(t.minutes) < 60 ? 'down the road' : 'by road'}${t.town ? `, in ${t.town}` : ''}`
/* The first town in full; one row of each after it, and the rest on a tap */
const openTowns = ref(new Set<string | null>())
const row = ref(1)
onMounted(() => { row.value = window.matchMedia('(min-width: 1024px)').matches ? 4 : window.matchMedia('(min-width: 768px)').matches ? 3 : window.matchMedia('(min-width: 480px)').matches ? 2 : 1 })
const cardsOf = (t: TownStays<StayResult>, i: number) => openTowns.value.has(t.town) ? t.stays : t.stays.slice(0, i ? row.value : Math.max(4, row.value))
/** The button goes, so focus moves to the first stay it showed */
function showAll(t: TownStays<StayResult>, i: number, ev: MouseEvent) {
  const [had, list] = [cardsOf(t, i).length, (ev.currentTarget as HTMLElement).previousElementSibling]
  openTowns.value = new Set([...openTowns.value, t.town])
  nextTick(() => list?.children[had]?.querySelector<HTMLElement>('a')?.focus())
}
async function goToTown(name: string) {
  const { fromTown, TOWNS } = await import('../lib/ghanaTowns')
  const town = TOWNS.find(t => t.name === name)
  if (town) setTo(fromTown(town))
}
const mapping = ref(false)
watch(to, () => { mapping.value = false })
const mapped = computed(() => near.value?.towns.flatMap(t => t.stays) ?? [])

const allShown = ref(false)
const shownStays = computed(() => allShown.value ? sorted.value : sorted.value.slice(0, 4))
const hiddenCount = computed(() => allShown.value ? 0 : Math.max(0, fitting.value.length - 4))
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
watch([arrival, nights, guests, () => when.value.children], () => {
  clearTimeout(timer)
  timer = setTimeout(load, 250)
})
onMounted(load)

const range = computed(() => stayRange(arrival.value, nights.value))
const weekdayOf = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', timeZone: 'UTC' })
const firstDay = computed(() => weekdayOf(arrival.value))

/** The planner with the rooms put together, as the price is for (#867) */
const togetherLink = computed(() => ({ path: planPath('stay-by-the-volta'), query: { stay: data.value?.together?.rooms[0]?.slug, with: data.value?.together?.rooms.slice(1).map(r => r.slug).join(','), date: arrival.value, nights: String(nights.value), ...whoQuery(when.value) } }))

/** The listing (#227), carrying the dates and group so its price matches the card */
const listingLink = (stay: StayResult) => ({ path: `/stays/${stay.slug}`, query: { date: arrival.value, nights: String(nights.value), ...whoQuery(when.value) } })
</script>

<template>
  <div>
    <section class="mx-auto max-w-5xl px-4 pt-8 sm:pt-14" aria-labelledby="stays-heading">
      <h1 id="stays-heading" class="max-w-xl font-heading text-[2.625rem] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-6xl">
        Where to, and when?
      </h1>
      <p class="mt-3 max-w-xl text-base text-ds-ink-muted">
        Change the place, the nights or who's coming, and I'll show what's free.
      </p>
      <WhenWho :model-value="when" where class="mt-5 max-w-md" @update:model-value="chose" />
      <p class="max-w-md text-sm font-semibold" :class="{ 'mt-2': gone }" role="status" data-day-gone>{{ gone }}</p>
      <!-- One row, once there is a place to look around -->
      <div v-if="to && fitting.length" class="filters mt-4" role="group" aria-label="Narrow it down" data-filters>
        <ChipSelect label="How far" :model-value="String(within)" :options="reachSteps(road.reachMinutes).map(m => ({ value: String(m), label: `Within ${reachWords(m)}` }))" is-on @update:model-value="reach = Number($event)" />
        <ChipSelect v-if="bands.length > 1" v-model="spend" label="Spend" :options="[{ value: '', label: 'Any spend', chip: 'Spend' }, ...bands]" :is-on="!!spend" />
        <ChipSelect v-if="feels.length" v-model="feel" label="Feel" :options="[{ value: '', label: 'Any feel', chip: 'Feel' }, ...feels]" :is-on="!!feel" />
        <button v-if="mapped.length" type="button" class="map-chip" :aria-pressed="mapping" @click="mapping = !mapping">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" /></svg>
          Map
        </button>
      </div>
    </section>

    <section class="mx-auto mt-10 max-w-5xl px-4" aria-labelledby="free-heading" aria-live="polite">
      <h2 id="free-heading" class="font-heading text-xl font-bold tracking-[-0.01em]" :class="{ 'sr-only': near }">
        {{ toName(to) }}, {{ range }}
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
          <p v-if="fitting.length && !near" class="mt-1 text-sm text-ds-ink-muted">
            {{ fitting.length === 1 ? '1 stay' : `${fitting.length} stays` }}{{ from && fitting.length > 1 ? ', nearest first' : '' }}. Tap a stay to see it, then book it on its own or plan things to do around it.
          </p>
          <p v-if="leftOutWords" class="mt-1 text-sm" data-left-out>{{ leftOutWords }}</p>
          <div v-if="!fitting.length" class="mt-3 max-w-xl rounded-ds-xl bg-ds-surface-muted p-5">
            <p class="font-bold">None of these stays takes children yet.</p>
            <p class="mt-1 text-sm text-ds-ink-muted">Tell me your dates and I'll find you somewhere that does.</p>
            <AskWhatsApp class="mt-4" />
          </div>
          <!-- No one stay fits, but rooms of one place do between them (#867, D376) -->
          <div v-if="data.together" class="mt-4 max-w-xl rounded-ds-xl bg-ds-surface-tint p-5 text-ds-ink" data-together>
            <p class="font-bold">No one stay is free for all {{ guests }} of you, but these are together</p>
            <ul class="mt-1 text-sm">
              <li v-for="r in data.together.rooms" :key="r.slug">{{ roomName(r) }}</li>
            </ul>
            <p class="mt-2 text-sm"><b>{{ formatCedis(data.together.amountPesewas) }}</b> for {{ nights === 1 ? '1 night' : `${nights} nights` }}. They sleep {{ data.together.sleeps }}.</p>
            <p v-if="data.together.onRequest" class="mt-1 text-[0.8125rem] font-semibold text-ds-warning">The lodge confirms</p>
            <NuxtLink :to="togetherLink" class="mt-3 inline-flex min-h-12 items-center rounded-ds-l bg-ds-primary px-5 font-bold text-ds-on-primary">Plan a stay in these</NuxtLink>
          </div>
          <!-- Four to a row on laptops, three on tablets, two on large phones (#226) -->
          <!-- The placeholders stay until the cards' code has loaded, so nothing below jumps (#243) -->
          <LazyStaysMap v-if="mapping && to" :stays="mapped" :to="to" :link="listingLink" class="mb-6" />
          <Suspense v-if="near">
            <div>
              <section v-for="(t, i) in near.towns" :key="t.town ?? t.stays[0]!.slug" :aria-labelledby="`town-${i}`" :class="{ 'mt-10': i }" :data-town="t.town">
                <div class="flex items-center gap-4">
                  <svg v-if="i" class="flex-none" width="16" height="56" viewBox="0 0 16 56" aria-hidden="true"><rect width="16" height="56" rx="8" fill="#e3e3e3" /><path d="M8 6v44" stroke="var(--ds-ink-muted)" stroke-width="2" stroke-dasharray="7 6" /></svg>
                  <div>
                    <h2 :id="`town-${i}`" class="font-heading text-xl font-bold tracking-[-0.01em]">{{ townTitle(t) }}</h2>
                    <p class="mt-1 text-sm text-ds-ink-muted">{{ t.stays.length === 1 ? '1 stay' : `${t.stays.length} stays` }}<template v-if="fromStart(t)">, {{ fromStart(t) }}</template></p>
                  </div>
                </div>
                <ul class="stay-grid mt-4">
                  <LazyStayCard v-for="s in cardsOf(t, i)" :key="s.slug" :stay="s" :where="lineOf(s)" :to="listingLink(s)" :nights="nights" :guests="guests" :first-day="firstDay" @nights="setNights" />
                </ul>
                <button v-if="t.stays.length > cardsOf(t, i).length" type="button" class="more-in" @click="showAll(t, i, $event)">
                  Show {{ t.stays.length - cardsOf(t, i).length }} more<template v-if="t.town"> in {{ t.town }}</template>
                </button>
              </section>
              <div v-if="!near.towns.length && fitting.length" class="max-w-xl rounded-ds-xl bg-ds-surface-muted p-5" data-nowhere>
                <template v-if="filtered">
                  <p class="font-bold">I have nothing like that within {{ reachWords(within) }} of {{ to!.name }}.</p>
                  <button type="button" class="big mt-4" @click="clear">Clear the filters</button>
                </template>
                <template v-else>
                  <p class="font-bold">I have nowhere within {{ reachWords(within) }} of {{ to!.name }} yet.</p>
                  <template v-if="none">
                    <p class="mt-1 text-sm text-ds-ink-muted">The nearest {{ none.stays.length === 1 ? 'is' : 'are' }} {{ none.town ? `in ${none.town}` : none.stays[0]!.name }}, {{ travelWords(none.minutes) }} by road.</p>
                    <button v-if="none.town" type="button" class="big mt-4" @click="goToTown(none.town)">Show stays in {{ none.town }}</button>
                  </template>
                  <button v-else type="button" class="big mt-4" @click="setTo(null)">Show every stay</button>
                  <AskWhatsApp class="mt-3" />
                </template>
              </div>
              <p v-if="near.unplaced" class="mt-6 text-[0.8125rem] text-ds-ink-muted">{{ near.unplaced === 1 ? '1 more stay has' : `${near.unplaced} more stays have` }} no place on the map yet. <button type="button" class="min-h-11 font-semibold text-ds-ink underline" @click="setTo(null)">Show every stay</button></p>
            </div>
            <template #fallback>
              <ul class="stay-grid mt-5" aria-hidden="true">
                <li v-for="i in 4" :key="i" class="ghost"><div class="ghost-photo" /></li>
              </ul>
            </template>
          </Suspense>
          <Suspense v-else-if="fitting.length">
            <ul class="stay-grid mt-5">
              <LazyStayCard v-for="s in shownStays" :key="s.slug" :stay="s" :where="lineOf(s)" :to="listingLink(s)" :nights="nights" :guests="guests" :first-day="firstDay" @nights="setNights" />
            </ul>
            <template #fallback>
              <ul class="stay-grid mt-5" aria-hidden="true">
                <li v-for="i in 4" :key="i" class="ghost"><div class="ghost-photo" /></li>
              </ul>
            </template>
          </Suspense>
          <!-- The rest appear as the guest scrolls near; the button is for keyboards and screen readers (#259) -->
          <div v-if="hiddenCount && !near" ref="moreMarker" class="mt-5">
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
.filters { display: flex; gap: 0.375rem; margin-inline: -1rem; padding: 3px 1rem; overflow-x: auto; scrollbar-width: none; }
.filters::-webkit-scrollbar { display: none; }
.map-chip, .more-in { display: inline-flex; flex: none; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; }
.map-chip { padding: 0 0.875rem; }
.map-chip[aria-pressed="true"] { border-color: var(--ds-ink); background: var(--ds-surface-tint); }
.more-in { margin-top: 1.25rem; }
[data-nowhere] :deep(.ask) { min-height: 44px; }
.big { width: 100%; min-height: 52px; padding: 0 1.25rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.map-chip:focus-visible, .more-in:focus-visible, .big:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.ghost { padding-bottom: 6rem; }
.ghost-photo { aspect-ratio: 1 / 1; border-radius: var(--ds-radius-xl); background: var(--ds-surface-muted); }
.stay-grid { display: grid; gap: 1.75rem 1.25rem; grid-template-columns: 1fr; }
@media (min-width: 480px) { .stay-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 768px) { .stay-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (min-width: 1024px) { .stay-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
</style>
