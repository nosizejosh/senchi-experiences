<script setup lang="ts">
/**
 * When and who (#827, D352; canvas "One slide-up sheet, two uses": B's quick
 * answers, A's calendar). This weekend, next weekend and a midweek escape,
 * each with its price; Cheapest weekend when they don't all cost the same;
 * Pick dates for the calendar, two taps, every night with its price and
 * every night that can't be booked with why; or say it. Who is adults,
 * children and a cot. The summary is always what the button will use.
 * On the Stays door it asks where, too (#1270, D470, `where`): each town with
 * its number of stays, Somewhere else for any other, or said in the same words;
 * the prices follow the place. The place never leaves the phone: every town's
 * prices come in one answer (`by=town`).
 * Every price is the quote engine's (`GET /api/stays/nights`, D39).
 */
import type { NearFrom } from '../../shared/utils/nearYou'
import { PLACES_OFF } from '../../shared/utils/places'
import { ROAD_DEFAULTS, type PlannerRules } from '../../shared/utils/plannerDefaults'
import { placeSaid } from '../lib/placeSaid'
import PlaceField from './PlaceField.vue'

const props = defineProps<{
  now: WhenWho
  stay?: string
  name?: string
  weekendNights?: number[] | null
  /** Ask where as well: the Stays door */
  where?: boolean
}>()
const emit = defineEmits<{ chose: [v: WhenWho], close: [] }>()
const sheet = ref<{ close: () => void } | null>(null)
const bookingWords = useBookingWords().value
/** Kept true while the sheet stays open, past midnight or the hour same-day bookings close (#863) */
const { today, earliest, latest } = useBookableDays()
const weekend = props.weekendNights?.length ? props.weekendNights : bookingWords.weekendNights
const midweek = bookingWords.midweekNights
const one = !!props.stay

/* Where: what's chosen here becomes the trip's place with the button, like the days */
const trip = useTrip()
const { data: rules } = useNuxtData<PlannerRules>('planner-rules')
const road = computed(() => rules.value?.road ?? ROAD_DEFAULTS)
const to = ref<NearFrom | null>(props.where ? trip.to.value : null)
/** What the phone may remember of it, when that isn't the place itself (D467) */
let keepTo: NearFrom | null = null
let moved = false
let fromSaid: NearFrom | null = null
const elsewhere = ref(false)
interface TownPrices { name: string, slug: string | null, lat: number, lng: number, stays: number }
const towns = ref<TownPrices[]>([])
const everywhere = ref<number | null>(null)
/** Whose prices: the town chosen; for a place with no stays, the nearest town that has some; '' for all */
const priceTown = computed(() => {
  if (!to.value || !towns.value.length) return ''
  const own = towns.value.find(t => t.name === to.value!.name)
  return (own ?? [...towns.value].sort((a, b) => travelMinutes(to.value!, a, road.value) - travelMinutes(to.value!, b, road.value))[0]!).name
})
function goTo(place: NearFrom | null, keep: NearFrom | null = place) {
  to.value = place
  keepTo = keep
  moved = true
  // The field goes with the choice: focus moves to the place chosen
  if (elsewhere.value) nextTick(() => document.querySelector<HTMLElement>('[data-where] [aria-pressed="true"]')?.focus())
  elsewhere.value = false
  note.value = null
}
const listed = computed(() => !to.value || towns.value.some(t => t.name === to.value!.name))

/* What's chosen; the page changes only with the button */
const picking = ref<Picking>({ arrive: props.now.date, leave: addDays(props.now.date, props.now.nights) })
const who = ref<StayWho>({ adults: props.now.adults, children: props.now.children, cot: props.now.cot })
const guests = computed(() => guestsOf(who.value))
/** Who prices and free nights are for: children leave out the stays for adults only (#866) */
const group = computed(() => `${guests.value}:${littleOnes(who.value)}`)
const chosen = computed<StayRange | null>(() => picking.value.leave ? { date: picking.value.arrive, nights: nightsBetween(picking.value.arrive, picking.value.leave) } : null)
const note = ref<string | null>(null)
function choose(r: StayRange) {
  picking.value = { arrive: r.date, leave: addDays(r.date, r.nights) }
  note.value = null
}
const isChosen = (r: StayRange) => !!chosen.value && rangeKey(chosen.value) === rangeKey(r)

/* Prices: the quick answers, the weekends to compare and the range chosen; again when who changes */
const answers = computed(() => quickAnswers({ earliest: earliest.value, latest: latest.value, weekend, midweek }))
const weekends = computed(() => weekendsAhead({ earliest: earliest.value, latest: latest.value, weekend, weeks: bookingWords.cheapestWeeks }))
/** By town, and '' for all of them (#1270) */
const offersBy = ref(new Map<string, Map<string, RangeOffer>>())
const offers = computed(() => offersBy.value.get(priceTown.value) ?? new Map<string, RangeOffer>())
type Priced = { nights: NightOffer[], ranges: RangeOffer[] }
const failed = ref(false)
const ask = (query: Record<string, string>) => $fetch<Priced & { stays?: number, towns?: Array<TownPrices & Priced> }>('/api/stays/nights', { query: { ...(props.where ? { by: 'town' } : {}),  guests: String(guests.value), ...(littleOnes(who.value) ? { children: String(littleOnes(who.value)) } : {}), ...(props.stay ? { stay: props.stay } : {}), ...query } })
function byTown(r: Awaited<ReturnType<typeof ask>>): Array<[string, Priced]> {
  if (r.towns) {
    towns.value = r.towns.map(({ name, slug, lat, lng, stays }) => ({ name, slug, lat, lng, stays }))
    everywhere.value = r.stays ?? null
  }
  return [['', r], ...(r.towns ?? []).map(t => [t.name, t] as [string, Priced])]
}
async function priceRanges(ranges: StayRange[]) {
  const forGroup = group.value
  const wanted = [...new Set(ranges.map(rangeKey))].filter(k => !offers.value.has(k))
  if (!wanted.length) return
  try {
    const r = await ask({ ranges: wanted.join(',') })
    if (forGroup !== group.value) return
    const next = new Map(offersBy.value)
    for (const [name, p] of byTown(r)) next.set(name, new Map([...next.get(name) ?? [], ...p.ranges.map(x => [rangeKey(x), x] as const)]))
    offersBy.value = next
    failed.value = false
  }
  catch {
    failed.value = true
  }
}
const allRanges = () => [...answers.value.flatMap(a => a.options), ...weekends.value, ...(chosen.value ? [chosen.value] : [])]
onMounted(() => priceRanges(allRanges()))
watch(chosen, (c) => { if (c) void priceRanges([c]) })
let timer: ReturnType<typeof setTimeout> | undefined
watch(group, () => {
  offersBy.value = new Map()
  nightsBy.value = new Map()
  clearTimeout(timer)
  timer = setTimeout(() => {
    void priceRanges(allRanges())
    if (calendar.value) void loadNights()
  }, 200)
})
onBeforeUnmount(() => clearTimeout(timer))
const offerOf = (r: StayRange) => offers.value.get(rangeKey(r))
const from = one ? '' : 'from '
function offerWords(r: StayRange): string {
  const o = offerOf(r)
  if (!o) return failed.value ? 'Price not in yet' : 'Checking…'
  if (o.free) return o.pricePesewas == null ? 'Price to confirm' : `${from}${formatCedis(o.pricePesewas)}`
  return o.why === 'adults' ? 'Adults only' : o.why === 'small' ? (one ? 'Too small for you' : 'Nothing big enough') : o.why === 'too_short' ? `At least ${nightsCount(o.minNights!)}` : o.why === 'closed' ? 'Not open' : one ? 'Taken' : 'All taken'
}
const cheapest = computed(() => cheapestOf(weekends.value.map(w => ({ ...w, pricePesewas: offerOf(w)?.pricePesewas ?? null }))))
function pickCheapest() {
  const c = cheapest.value
  if (!c) return
  choose(c)
  note.value = `${rangeWords(c, 'to')} is the lowest price of the next ${weekends.value.length} weekends.`
}

/* The summary: always true of what the button will use */
const summary = computed(() => `${to.value ? `${to.value.name}, ` : ''}${chosen.value ? rangeWords(chosen.value) : `${stayDay(picking.value.arrive)}, leaving…`}`)
const summaryLine = computed(() => {
  if (!chosen.value) return 'Tap the day you leave'
  const o = offerOf(chosen.value)
  const price = !o ? (failed.value ? 'I couldn\'t check the price just now' : 'checking the price…')
    : o.free ? `${o.pricePesewas == null ? 'price to confirm' : `${from}${formatCedis(o.pricePesewas)}`}${to.value && priceTown.value && priceTown.value !== to.value.name ? ` in ${priceTown.value}, the nearest I have` : ''}`
      : o.why === 'adults' ? (one ? 'for adults only' : 'every stay here is for adults only') : o.why === 'small' ? (one ? 'too small for all of you' : 'nothing sleeps all of you')
        : o.why === 'too_short' ? `at least ${nightsCount(o.minNights!)} from that day` : one ? 'taken on one of these nights' : 'nothing free on all of these nights'
  return `${nightsCount(chosen.value.nights)} · ${whoWords(who.value)} · ${price}`
})
const rooms = computed(() => {
  const o = chosen.value && offerOf(chosen.value)
  if (o?.together) return `Sleeps ${o.sleeps} · ${o.together.map(roomName).join(' + ')}`
  return o?.rooms ? `Sleeps ${o.sleeps} · ${o.rooms} rooms` : null
})
/* A stay's page can't use nights that stay can't take; the door may still show what else there is, and so may a page for adults only, which says where children can stay (#866) */
const usable = computed(() => !!chosen.value && !(one && offerOf(chosen.value)?.free === false && offerOf(chosen.value)?.why !== 'adults'))
function use() {
  if (!chosen.value || !usable.value) return
  if (props.where) {
    if (moved) trip.setTo(to.value, keepTo)
    if (fromSaid) trip.setFrom(fromSaid)
  }
  emit('chose', { ...chosen.value, ...who.value })
  sheet.value?.close()
}

/* The calendar: open at once on a stay's page, where the nights are the question */
const calendar = ref(one)
const nightsBy = ref(new Map<string, Map<string, NightOffer>>())
const nights = computed(() => nightsBy.value.get(priceTown.value) ?? new Map<string, NightOffer>())
const start = computed(() => weekStart(earliest.value))
const weeksOf = (upTo: string) => Math.ceil((nightsBetween(start.value, upTo) + 1) / 7)
const weeks = ref(8)
const lastWeek = computed(() => weeksOf(latest.value))
const days = computed(() => Array.from({ length: Math.min(weeks.value, lastWeek.value) * 7 }, (_, i) => addDays(start.value, i)))
/** A day the calendar offers that can be booked */
const inside = (d: string) => d >= earliest.value && d <= latest.value
const nightsFailed = ref(false)
let loading: Promise<void> | null = null
/** The nights not asked for yet, ten weeks at a time */
async function loadNights() {
  if (loading) return loading
  loading = (async () => {
    const forGroup = group.value
    let next = days.value.find(d => inside(d) && !nights.value.has(d))
    while (next && forGroup === group.value) {
      const until = [addDays(next, 69), days.value.at(-1)!, latest.value].sort()[0]!
      const r = await ask({ from: next, to: until }).catch(() => null)
      nightsFailed.value = !r
      if (!r || forGroup !== group.value) break
      const all = new Map(nightsBy.value)
      for (const [name, p] of byTown(r)) {
        const got = new Map([...all.get(name) ?? [], ...p.nights.map(n => [n.date, n] as const)])
        // A night nothing came back for is asked once, not for ever
        for (let d = next; d <= until; d = addDays(d, 1)) if (!got.has(d)) got.set(d, { date: d, free: false, pricePesewas: null, why: 'closed', minNights: 1 })
        all.set(name, got)
      }
      nightsBy.value = all
      next = days.value.find(d => inside(d) && !nights.value.has(d))
    }
  })()
  await loading
  loading = null
  // Who changed while these were on their way: ask again
  if (calendar.value && !nightsFailed.value && days.value.some(d => inside(d) && !nights.value.has(d))) void loadNights()
}
const box = ref<HTMLElement | null>(null)
/** Weeks enough to show the days chosen, however far off they were said or tapped */
const reach = () => { weeks.value = Math.max(weeks.value, weeksOf(picking.value.leave ?? picking.value.arrive) + 2) }
async function showCalendar(open: boolean) {
  calendar.value = open
  note.value = null
  if (!open) return
  reach()
  void loadNights()
  await nextTick()
  toDay(picking.value.arrive)
}
/** Ask again for whatever didn't come: the answers' prices and, when it's open, the calendar's */
function tryAgain() {
  void priceRanges(allRanges())
  if (calendar.value) void loadNights()
}
function toDay(d: string) {
  const el = box.value?.querySelector<HTMLElement>(`[data-day="${d}"]`)
  // One week above it, so it doesn't sit under the weekdays
  if (el && box.value) box.value.scrollTop = Math.max(0, el.offsetTop - el.offsetHeight - 28)
}
onMounted(() => { if (one) void showCalendar(true) })
const month = ref(picking.value.arrive)
function onScroll() {
  const el = box.value
  if (!el) return
  const row = Math.floor(el.scrollTop / 52)
  month.value = days.value[Math.min(row * 7 + 6, days.value.length - 1)] ?? month.value
  if (el.scrollTop + el.clientHeight > el.scrollHeight - 160 && weeks.value < lastWeek.value) {
    weeks.value += 6
    void loadNights()
  }
}
const monthWords = computed(() => formatDate(new Date(`${month.value}T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' }))
const inBand = (d: string) => !!picking.value.leave && d >= picking.value.arrive && d <= picking.value.leave
const isEnd = (d: string) => d === picking.value.arrive || d === picking.value.leave
const past = (d: string) => !inside(d)
const cellPrice = (d: string) => {
  const n = nights.value.get(d)
  if (!n || past(d)) return ''
  if (!n.free) return n.why === 'closed' ? 'closed' : n.why === 'small' || n.why === 'adults' ? '' : 'taken'
  return n.pricePesewas == null ? 'ask' : (n.pricePesewas / 100).toLocaleString('en-GB', { maximumFractionDigits: 0 })
}
function cellLabel(d: string): string {
  const n = nights.value.get(d)
  const day = formatDate(new Date(`${d}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  const is = d === picking.value.arrive ? ', you arrive' : d === picking.value.leave ? ', you leave' : ''
  if (past(d)) return `${day}, can't be booked`
  return `${day}${is}${!n ? '' : !n.free ? `, ${n.why === 'closed' ? 'not open' : n.why === 'small' ? 'too small for all of you' : n.why === 'adults' ? 'for adults only' : 'taken'}` : n.pricePesewas == null ? ', price to confirm' : `, ${from}${formatCedis(n.pricePesewas)}${n.peak ? `, ${n.peak}` : ''}`}`
}
const peaks = computed(() => [...new Set([...nights.value.values()].map(n => n.peak).filter((p): p is string => !!p))])
function tap(d: string) {
  cursor.value = d
  if (past(d)) return
  const r = tapDay(picking.value, d, nights.value, one)
  picking.value = r.picking
  note.value = r.note ?? (nights.value.has(d) || r.picking.leave ? null : 'One moment, I\'m still checking that night.')
}
/* One stop for Tab, then the arrows move by day and week (the days are a grid of buttons) */
const cursor = ref(picking.value.arrive)
const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
function onKey(e: KeyboardEvent) {
  const by = MOVES[e.key]
  if (!by) return
  e.preventDefault()
  const to = addDays(cursor.value, by)
  if (to < earliest.value || to > days.value.at(-1)!) return
  cursor.value = to
  nextTick(() => box.value?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus())
}

/* The first day moved on while the sheet was open (#863): the days chosen move with it, and the new answers are priced */
watch(earliest, (first) => {
  const m = movedOn({ date: picking.value.arrive, nights: chosen.value?.nights ?? 1 }, first)
  if (m) {
    if (chosen.value) choose(m.range)
    else picking.value = { arrive: first, leave: null }
    note.value = m.note
  }
  if (cursor.value < first) cursor.value = first
  void priceRanges(allRanges())
  if (calendar.value) void loadNights()
})

/* Who, not how many (children and a cot open on a tap) */
const more = ref(who.value.children > 0 || who.value.cot)
const setAdults = (n: number) => { who.value = { ...who.value, adults: Math.min(Math.max(n, 1), STAY_GUESTS_MOST - who.value.children) } }
const setChildren = (n: number) => { who.value = { ...who.value, children: Math.min(Math.max(n, 0), STAY_GUESTS_MOST - who.value.adults) } }

/* Say it */
const said = ref('')
const proven = useProvenPlaces(props.where)
function hear() {
  if (!said.value.trim()) {
    note.value = null
    return
  }
  // A place first, so "in May" is still a month and "from Friday" a day
  const place = props.where ? placeSaid(said.value, { bare: true, proven: proven.value }) : null
  const got = parseStayWords(place?.rest ?? said.value, { today: today.value, earliest: earliest.value, latest: latest.value, weekend, midweek }) ?? {}
  if (!Object.keys(got).length && !place?.to && !place?.from) {
    note.value = props.where ? 'I didn\'t catch a place, a day or how many of you. Try "Akosombo, from Friday for four of us".' : 'I didn\'t catch a day or how many of you. Try "two nights from Friday for four of us".'
    return
  }
  const heard = { adults: got.adults ?? who.value.adults, children: got.children ?? who.value.children, cot: got.cot ?? who.value.cot }
  if (guestsOf(heard) > STAY_GUESTS_MOST) {
    note.value = `I can take up to ${STAY_GUESTS_MOST} of you here. For more, tap Ask a person at the top of the page.`
    return
  }
  who.value = heard
  if (place?.to) goTo(place.to)
  if (place?.from) fromSaid = place.from
  if (got.children || got.cot) more.value = true
  if (got.cheapest) {
    said.value = ''
    if (cheapest.value) pickCheapest()
    else note.value = 'I can\'t see one weekend cheaper than the others just now. Pick the one that suits you.'
    return
  }
  if (got.date || got.nights) choose({ date: got.date ?? picking.value.arrive, nights: got.nights ?? chosen.value?.nights ?? 1 })
  cursor.value = picking.value.arrive
  said.value = ''
  note.value = `Got it: ${[place?.to?.name, place?.from ? `from ${place.from.name}` : null, got.date || got.nights ? `${rangeWords(chosen.value!, 'to')}, ${nightsCount(chosen.value!.nights)}` : null, got.adults || got.children != null || got.cot != null ? whoWords(who.value) : null].filter(Boolean).join(', ')}.`
  if (calendar.value) {
    reach()
    void loadNights()
    nextTick(() => toDay(picking.value.arrive))
  }
}
const speech = useSpeech((text) => {
  said.value = text
  hear()
})
watch(() => speech.heard.value, (h) => { if (speech.listening.value && h) said.value = h })

const heading = ref<HTMLElement | null>(null)
onMounted(() => nextTick(() => heading.value?.focus({ preventScroll: true })))
</script>

<template>
  <SlideSheet ref="sheet" labelledby="ww-h" @close="emit('close')">
    <template #top>
      <h2 id="ww-h" ref="heading" tabindex="-1" class="ww-h">{{ one ? `Your nights at ${name}` : where ? 'Where and when?' : 'When suits you?' }}</h2>
    </template>

    <form class="say mx-4" @submit.prevent="hear">
      <label for="ww-say" class="sr-only">{{ where ? 'Say where, when and how many of you' : 'Say when and how many of you' }}</label>
      <input id="ww-say" v-model="said" type="text" maxlength="200" autocomplete="off" enterkeyhint="go" :placeholder="speech.listening.value ? 'Listening…' : where ? 'Say it: “Akosombo, from Friday”' : 'Say it: “two nights from Friday”'">
      <TalkButton :has-text="!!said.trim()" :listening="speech.listening.value" :supported="speech.supported.value" send-label="Use my words" @listen="speech.toggle()" />
    </form>
    <p class="note" :class="{ 'is-on': note }" role="status">{{ note }}</p>

    <div v-if="where" class="px-4 pt-4" data-where>
      <h3 id="ww-where" class="text-[0.9375rem] font-bold leading-5">Where</h3>
      <div class="mt-1.5 flex flex-wrap gap-2" role="group" aria-labelledby="ww-where">
        <button type="button" class="place" :aria-pressed="!to" data-to="" @click="goTo(null)">{{ DEFAULT_TO.anywhere }}{{ everywhere ? `, ${everywhere}` : '' }}</button>
        <button v-for="t in towns" :key="t.name" type="button" class="place" :aria-pressed="to?.name === t.name" :data-to="t.name" @click="goTo({ slug: t.slug, name: t.name, lat: t.lat, lng: t.lng })">{{ t.name }}, {{ t.stays }}<span class="sr-only"> {{ t.stays === 1 ? 'stay' : 'stays' }}</span></button>
        <button v-if="!listed" type="button" class="place" aria-pressed="true" :data-to="to!.name" @click="elsewhere = true">{{ to!.name }}</button>
        <button type="button" class="place" :aria-expanded="elsewhere" data-elsewhere @click="elsewhere = !elsewhere">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
          Somewhere else
        </button>
      </div>
      <PlaceField v-if="elsewhere" class="mt-2" input-id="ww-place" label="Where to?" :near="to" :road="road" :places="PLACES_OFF" autofocus @chose="goTo" />
    </div>

    <div v-if="!calendar" class="answers">
      <div v-for="a in answers" :key="a.key" role="group" :aria-labelledby="`ww-${a.key}`">
        <h3 :id="`ww-${a.key}`" class="text-[0.9375rem] font-bold leading-5">{{ a.title }}, {{ rangeWords(a.options[0]!, 'to') }}</h3>
        <div class="mt-1.5 flex gap-2">
          <button v-for="r in a.options" :key="rangeKey(r)" type="button" class="answer" :aria-pressed="isChosen(r)" :data-range="rangeKey(r)" @click="choose(r)">
            <span class="flex items-center justify-between gap-1">
              <span class="font-extrabold">{{ weekdayWords(r) }}</span>
              <span class="flex text-ds-primary"><span class="sr-only">, {{ nightsCount(r.nights) }}, </span><svg v-for="n in r.nights" :key="n" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.500 10A6 6 0 0 1 6 2.500 6 6 0 1 0 13.500 10z" fill="currentColor" /></svg></span>
            </span>
            <span class="mt-0.5 block text-sm">{{ offerWords(r) }}</span>
          </button>
        </div>
      </div>
    </div>
    <p v-if="!calendar && failed" class="px-5 pt-2 text-sm text-ds-ink-muted">I couldn't check the prices just now. <button type="button" class="font-semibold text-ds-ink underline" @click="tryAgain">Try again</button></p>
    <div v-if="calendar" class="cal">
      <p class="cal-month" aria-live="polite">{{ monthWords }}</p>
      <div ref="box" class="cal-box" role="group" aria-label="Choose the day you arrive, then the day you leave. Arrow keys move between days" @scroll.passive="onScroll" @keydown="onKey">
        <div class="week is-names" aria-hidden="true"><span v-for="d in ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']" :key="d">{{ d }}</span></div>
        <div class="week">
          <button
            v-for="d in days"
            :key="d"
            type="button"
            class="day"
            :class="{ 'is-past': past(d), 'is-off': !past(d) && nights.get(d)?.free === false, 'is-peak': nights.get(d)?.peak, 'is-end': isEnd(d), 'in-band': inBand(d), 'is-arrive': d === picking.arrive && picking.leave, 'is-leave': d === picking.leave }"
            :data-day="d"
            :tabindex="d === cursor ? 0 : -1"
            :aria-pressed="isEnd(d)"
            :aria-disabled="past(d) ? 'true' : undefined"
            @click="tap(d)"
          >
            <span class="sr-only">{{ cellLabel(d) }}</span>
            <b aria-hidden="true">{{ d.endsWith('-01') ? monthDay(d) : Number(d.slice(8)) }}</b>
            <span class="price" aria-hidden="true">{{ cellPrice(d) }}</span>
          </button>
        </div>
      </div>
      <p class="px-5 pt-1.5 text-[0.8125rem] leading-[1.125rem] text-ds-ink-muted">
        <template v-if="nightsFailed">I couldn't check the prices just now. <button type="button" class="font-semibold text-ds-ink underline" @click="tryAgain">Try again</button></template>
        <template v-else>GH₵ a night{{ one ? '' : ', for the cheapest stay free, or rooms together' }}<template v-if="peaks.length">. <b class="text-ds-hibiscus-deep">{{ peaks.join(', ') }}</b> in red</template></template>
      </p>
    </div>

    <div class="flex gap-2 px-4 pt-3.5">
      <button type="button" class="chip" :aria-expanded="calendar" data-pick-dates @click="showCalendar(!calendar)">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
        {{ calendar ? 'Quick answers' : 'Pick dates' }}
      </button>
      <button v-if="cheapest" type="button" class="chip" :aria-pressed="isChosen(cheapest)" @click="pickCheapest">Cheapest weekend</button>
    </div>

    <div class="who">
      <div class="who-row">
        <span id="ww-adults" class="flex-1 font-bold">{{ more ? 'Adults' : 'Who’s coming' }}</span>
        <button type="button" class="step" :disabled="who.adults <= 1" aria-label="One adult fewer" @click="setAdults(who.adults - 1)">−</button>
        <span class="count" aria-live="polite">{{ who.adults }}<span class="sr-only"> {{ who.adults === 1 ? 'adult' : 'adults' }}</span></span>
        <button type="button" class="step" :disabled="guests >= STAY_GUESTS_MOST" aria-label="One adult more" @click="setAdults(who.adults + 1)">+</button>
      </div>
      <button v-if="!more" type="button" class="more" @click="more = true">Children, or a cot?</button>
      <template v-else>
        <div class="who-row">
          <span class="flex-1"><span class="block font-bold">Children</span><span class="block text-sm text-ds-ink-muted">They count towards the beds</span></span>
          <button type="button" class="step" :disabled="who.children <= 0" aria-label="One child fewer" @click="setChildren(who.children - 1)">−</button>
          <span class="count" aria-live="polite">{{ who.children }}<span class="sr-only"> {{ who.children === 1 ? 'child' : 'children' }}</span></span>
          <button type="button" class="step" :disabled="guests >= STAY_GUESTS_MOST" aria-label="One child more" @click="setChildren(who.children + 1)">+</button>
        </div>
        <button type="button" role="switch" class="who-row w-full text-left" :aria-checked="who.cot" @click="who = { ...who, cot: !who.cot }">
          <span class="flex-1"><span class="block font-bold">A cot</span><span class="block text-sm text-ds-ink-muted">I'll pass it to your host when you book</span></span>
          <span class="switch" aria-hidden="true"><i /></span>
        </button>
      </template>
    </div>

    <template #foot>
      <div class="mb-2.5" aria-live="polite" data-summary>
        <p class="text-lg font-extrabold leading-6 tracking-[-0.015em]">{{ summary }}</p>
        <p class="text-sm leading-5 text-ds-ink-muted">{{ summaryLine }}</p>
        <p v-if="rooms" class="text-sm leading-5 text-ds-ink-muted">{{ rooms }}</p>
      </div>
      <button type="button" class="use" :aria-disabled="usable ? undefined : 'true'" @click="use">{{ one ? 'Use these nights' : 'Show stays' }}</button>
    </template>
  </SlideSheet>
</template>

<style scoped>
.ww-h { overflow: hidden; font-size: 1.375rem; line-height: 1.75rem; font-weight: 800; letter-spacing: -0.025em; text-overflow: ellipsis; white-space: nowrap; outline: none; }
.say { display: flex; align-items: center; gap: 0.5rem; padding: 3px 3px 3px 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; }
.say input { flex: 1; min-width: 0; padding: 0.625rem 0; border: 0; outline: none; box-shadow: none; background: transparent; font-size: 1rem; }
.say input::placeholder { color: var(--ds-ink-muted); opacity: 1; font-size: 0.9375rem; }
.say:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 2px var(--ds-ink); }
.note.is-on { margin: 0.625rem 1rem 0; padding: 0.625rem 0.875rem; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); font-size: 0.9375rem; line-height: 1.3125rem; font-weight: 600; }
.place { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; }
.place[aria-pressed="true"] { border-color: var(--ds-ink); box-shadow: inset 0 0 0 1px var(--ds-ink); background: var(--ds-surface-tint); }
.answers { display: flex; flex-direction: column; gap: 0.875rem; padding: 1.125rem 1rem 0; }
.answer { flex: 1 1 0; min-width: 0; min-height: 64px; padding: 0.625rem 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); text-align: left; }
.answer[aria-pressed="true"] { border-color: var(--ds-ink); box-shadow: inset 0 0 0 1px var(--ds-ink); background: var(--ds-surface-tint); }
.chip { display: flex; flex: 1 1 0; align-items: center; justify-content: center; gap: 0.5rem; min-height: 48px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; white-space: nowrap; }
.chip[aria-pressed="true"] { border-color: var(--ds-ink); background: var(--ds-ink); color: #fff; }

.cal { padding-top: 0.75rem; }
.cal-month { padding: 0 1.25rem 0.25rem; font-size: 0.9375rem; font-weight: 700; }
/* Five weeks and the names of the days; the rest scrolls */
.cal-box { position: relative; height: calc(5 * 52px + 24px); overflow-y: auto; overscroll-behavior: contain; padding: 0 0.75rem; }
.week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.week.is-names { position: sticky; top: 0; z-index: 2; background: var(--ds-surface-raised); color: var(--ds-ink-muted); font-size: 0.8125rem; font-weight: 600; line-height: 24px; text-align: center; }
.day { position: relative; z-index: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 52px; color: var(--ds-ink); }
.day b { font-size: 1rem; line-height: 1.25rem; font-weight: 700; white-space: nowrap; }
.day .price { min-height: 15px; font-size: 0.75rem; line-height: 15px; color: var(--ds-ink-muted); }
/* A night runs from one day into the next, so the band goes from the middle of the first to the middle of the last */
.day.in-band::before { content: ''; position: absolute; z-index: -2; inset: 3px 0; background: var(--ds-surface-tint); }
.day.in-band.is-arrive::before { left: 50%; }
.day.in-band.is-leave::before { right: 50%; }
.day.in-band .price { color: #5f5f5f; }
.day.is-end::after { content: ''; position: absolute; z-index: -1; inset: 3px; border-radius: 14px; background: var(--ds-ink); }
.day.is-past b { color: #767676; font-weight: 500; }
.day.is-past { cursor: default; }
.day.is-off b { color: #707070; font-weight: 500; text-decoration: line-through; }
.day.is-peak .price { color: var(--ds-hibiscus-deep); font-weight: 700; }
.day.is-end b, .day.is-end .price { color: #fff; text-decoration: none; }
.day:focus-visible { z-index: 1; outline: 3px solid var(--ds-focus); outline-offset: -3px; border-radius: 14px; }

.who { margin: 0.875rem 1rem 0; padding: 0.375rem 0 0.75rem; border-top: 1px solid var(--ds-line); }
.who-row { display: flex; align-items: center; gap: 0.5rem; min-height: 56px; }
.step { display: grid; flex: none; place-items: center; width: 48px; height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-size: 1.25rem; font-weight: 700; line-height: 1; }
.step:disabled { opacity: 0.4; }
.count { min-width: 1.5rem; text-align: center; font-size: 1.125rem; font-weight: 800; font-variant-numeric: tabular-nums; }
.more { min-height: 44px; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.switch { position: relative; flex: none; width: 52px; height: 32px; border-radius: 999px; background: #767676; transition: background-color 150ms ease; }
.switch i { position: absolute; top: 3px; left: 3px; width: 26px; height: 26px; border-radius: 999px; background: #fff; transition: transform 150ms ease; }
[aria-checked="true"] .switch { background: var(--ds-lagoon-deep); }
[aria-checked="true"] .switch i { transform: translateX(20px); }
.use { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: var(--ds-radius-m); background: var(--ds-primary); color: var(--ds-on-primary); font-size: 1.0625rem; font-weight: 800; }
.use:hover { background: var(--ds-primary-hover); }
.use[aria-disabled="true"] { background: var(--ds-surface-muted); color: var(--ds-ink-muted); cursor: default; }
.answer:focus-visible, .chip:focus-visible, .step:focus-visible, .use:focus-visible, .more:focus-visible, .who-row:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .switch, .switch i { transition: none; } }
</style>
