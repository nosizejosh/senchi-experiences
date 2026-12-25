<script setup lang="ts">
/**
 * Booking a stay from its listing (#227): when, nights and who (carried over
 * from the Stays door in the address), the price for exactly that from the
 * quote engine (GET /api/stays), and two ways on:
 * - Book this stay: the planner with the stay alone, nothing else added.
 * - Things to do while you're here: what's open on each day of the stay;
 *   keep any, and the button books the stay with them (#201).
 * Too few nights, too many people, closed or full each say why and, where
 * it can, offer the fix. Nothing is held or booked here; the planner hands
 * over to checkout in slice 3.
 */
const props = defineProps<{ slug: string, name: string }>()

interface StayLine {
  slug: string
  amountPesewas: number | null
  unitLabel: string
  /** The nights by rate, when they aren't all the weekday rate (#209) */
  nightRates?: NightRateGroup[] | null
  note: string | null
  availability: 'open' | 'closed' | 'full' | 'on_request' | 'too_short'
  minNights?: number | null
  bestFor?: number | null
  tooSmall?: boolean
  sleepsUpTo?: number | null
}
interface Fit { slug: string, name: string, days: Array<{ day: number, startTimes: string[] }> }

const route = useRoute()
const router = useRouter()
const TRIP_THEME = 'stay-by-the-volta'
const today = new Date().toISOString().slice(0, 10)
const words = useBookingWords().value
/** The first day a stay can start (today by default) and how far ahead, from System → Bookings (#657, #858) */
const earliest = addDays(today, words.earliestDays ?? 0)
const earliestWords = earliest === today ? 'today' : earliest === addDays(today, 1) ? 'tomorrow' : formatDate(new Date(`${earliest}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const horizonDays = words.horizonDays
const latest = addDays(today, horizonDays)
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const intIn = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= lo && n <= hi ? n : d
}
const date = ref(isDate(route.query.date) && route.query.date >= earliest && route.query.date <= latest ? route.query.date : arrivalFor('this-weekend', today, earliest))
const nights = ref(intIn(route.query.nights, 1, 14, 1))
const guests = ref(intIn(route.query.guests, 1, 10, 2))
const setNights = (n: number) => { nights.value = Math.min(Math.max(n, 1), 14) }
const setGuests = (n: number) => { guests.value = Math.min(Math.max(n, 1), 10) }
const validDate = computed(() => date.value >= earliest && date.value <= latest)
// The address follows, so a reload or a shared link shows the same price
watch([date, nights, guests], () => {
  router.replace({ query: { ...route.query, date: date.value, nights: String(nights.value), guests: String(guests.value) } })
})

const line = ref<StayLine | null>(null)
const fits = ref<Fit[]>([])
const loaded = ref(false)
const failed = ref(false)
async function load() {
  if (!validDate.value) return
  try {
    const r = await $fetch<{ stays: StayLine[], fits: Fit[] }>('/api/stays', { query: { date: date.value, nights: nights.value, guests: guests.value } })
    line.value = r.stays.find(s => s.slug === props.slug) ?? null
    fits.value = r.fits
    failed.value = false
  }
  catch {
    failed.value = true
  }
  finally {
    loaded.value = true
  }
}
let timer: ReturnType<typeof setTimeout> | undefined
watch([date, nights, guests], () => {
  clearTimeout(timer)
  timer = setTimeout(load, 250)
})
onMounted(load)

const off = computed(() => !!line.value && ['closed', 'full', 'too_short'].includes(line.value.availability))
const range = computed(() => stayRange(date.value, nights.value))
const weekdayOf = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'long', timeZone: 'UTC' })
const WORDS = ['no one', 'one', 'two', 'three', 'four', 'five', 'six']
const word = (n: number) => WORDS[n] ?? String(n)
const about = useApproxPrice()

/* Things to do, kept on the day the guest wants (#201) */
const kept = ref<Record<string, number>>({})
const keptCount = computed(() => Object.keys(kept.value).length)
function toggle(slug: string, day: number) {
  const next = { ...kept.value }
  if (next[slug] === day) delete next[slug]
  else next[slug] = day
  kept.value = next
}
watch(fits, (f) => {
  kept.value = Object.fromEntries(Object.entries(kept.value).filter(([slug, day]) => f.some(x => x.slug === slug && x.days.some(d => d.day === day))))
})
const fitDays = computed(() => Array.from({ length: nights.value + 1 }, (_, day) => ({
  day,
  label: day === nights.value ? `${weekdayOf(addDays(date.value, day))}, the day you leave` : weekdayOf(addDays(date.value, day)),
  fits: fits.value.flatMap(f => f.days.filter(x => x.day === day).map(x => ({ slug: f.slug, label: x.startTimes.length ? `${f.name}, ${x.startTimes[0]}` : f.name })))
})).filter(g => g.fits.length))

const bookLink = computed(() => ({
  path: `/plan/${TRIP_THEME}`,
  query: { stay: props.slug, ...(keptCount.value ? { with: Object.entries(kept.value).map(([s, d]) => d ? `${s}@${d}` : s).join(',') } : {}), date: date.value, nights: String(nights.value), guests: String(guests.value) }
}))
</script>

<template>
  <div class="space-y-6">
    <section class="book-box" aria-labelledby="book-h">
      <h2 id="book-h" class="font-heading text-xl font-extrabold">Book {{ name }}</h2>
      <div class="mt-3 grid grid-cols-2 gap-2">
        <label class="field col-span-2">
          <span class="text-[0.8125rem] text-ds-ink-muted">Arriving</span>
          <input v-model="date" type="date" :min="earliest" :max="latest" class="mt-0.5 block w-full bg-transparent text-base font-bold" aria-describedby="range-l" @click="openDatePicker($event.target, $event)">
        </label>
        <div class="field">
          <p id="bn-l" class="text-[0.8125rem] text-ds-ink-muted">Nights</p>
          <div class="flex items-center justify-between" role="group" aria-labelledby="bn-l">
            <button type="button" class="step" :disabled="nights <= 1" aria-label="One night fewer" @click="setNights(nights - 1)">−</button>
            <span class="font-extrabold tabular-nums" aria-live="polite">{{ nights }}</span>
            <button type="button" class="step" :disabled="nights >= 14" aria-label="One night more" @click="setNights(nights + 1)">+</button>
          </div>
        </div>
        <div class="field">
          <p id="bg-l" class="text-[0.8125rem] text-ds-ink-muted">Who</p>
          <div class="flex items-center justify-between" role="group" aria-labelledby="bg-l">
            <button type="button" class="step" :disabled="guests <= 1" aria-label="One fewer person" @click="setGuests(guests - 1)">−</button>
            <span class="font-extrabold tabular-nums" aria-live="polite">{{ guests }}</span>
            <button type="button" class="step" :disabled="guests >= 10" aria-label="One more person" @click="setGuests(guests + 1)">+</button>
          </div>
        </div>
      </div>
      <p id="range-l" class="mt-2 text-sm text-ds-ink-muted">{{ range }}</p>
      <p v-if="!validDate" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">Pick a day from {{ earliestWords }}, up to {{ aheadWords(horizonDays) }} ahead.</p>

      <div class="mt-4" aria-live="polite">
        <p v-if="!loaded" class="text-sm text-ds-ink-muted">Checking those nights…</p>
        <p v-else-if="failed" class="text-sm font-semibold text-ds-danger">I couldn't check those nights. Try again in a moment.</p>
        <p v-else-if="!line" class="text-sm font-semibold">This stay isn't open for booking yet.</p>
        <template v-else-if="line.tooSmall">
          <p class="font-semibold text-ds-danger">Sleeps {{ line.sleepsUpTo === 1 ? 'one' : `up to ${line.sleepsUpTo}` }}, so it can't take {{ guests }} of you.</p>
        </template>
        <template v-else-if="line.availability === 'too_short' && line.minNights">
          <p class="font-semibold">{{ line.note }}.</p>
          <button type="button" class="book-btn mt-3" @click="setNights(line.minNights)">Make it {{ line.minNights }} nights</button>
        </template>
        <p v-else-if="off" class="font-semibold text-ds-danger">{{ line.availability === 'full' ? 'Full' : 'Not open' }} {{ nights === 1 ? `on ${weekdayOf(date)}` : 'on one of these nights' }}. Try other dates.</p>
        <template v-else>
          <p class="text-2xl font-extrabold tracking-tight">{{ line.amountPesewas != null ? formatCedis(line.amountPesewas) : 'Price to confirm' }}</p>
          <p v-if="nightRateWords(line.nightRates, formatCedis)" class="text-sm">{{ nightRateWords(line.nightRates, formatCedis) }}</p>
          <p class="text-sm text-ds-ink-muted">{{ line.unitLabel }}<template v-if="about(line.amountPesewas)">, {{ about(line.amountPesewas) }}</template></p>
          <p v-if="line.bestFor && guests > line.bestFor" class="mt-1 text-sm">Best for {{ word(line.bestFor) }}, tight for {{ word(guests) }}.</p>
          <p v-if="line.availability === 'on_request'" class="mt-1 text-sm font-semibold text-ds-warning">The lodge confirms these nights.</p>
          <NuxtLink :to="bookLink" class="book-btn mt-4">{{ keptCount ? `Book with ${keptCount} ${keptCount === 1 ? 'thing' : 'things'} to do` : 'Book this stay' }}</NuxtLink>
          <p class="mt-2 text-[0.8125rem] text-ds-ink-muted">Nothing to pay yet. You see the whole stay before anything is booked.</p>
        </template>
      </div>
    </section>

    <section v-if="line && !off && fitDays.length" aria-labelledby="todo-h">
      <h2 id="todo-h" class="font-heading text-lg font-extrabold">Things to do while you're here</h2>
      <p class="mt-1 text-sm text-ds-ink-muted">Keep any and I'll add them to your stay on that day. Or book the stay on its own.</p>
      <div v-for="g in fitDays" :key="g.day" class="mt-3">
        <p class="text-[0.8125rem] font-bold">{{ g.label }}</p>
        <ul class="mt-1.5 flex flex-wrap gap-2" :aria-label="`Open on ${g.label}`">
          <li v-for="f in g.fits" :key="f.slug">
            <button type="button" class="fit" :aria-pressed="kept[f.slug] === g.day" @click="toggle(f.slug, g.day)">
              <span class="fit-mark" aria-hidden="true">{{ kept[f.slug] === g.day ? '✓' : '+' }}</span>{{ f.label }}
            </button>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>

<style scoped>
.book-box { padding: 1.25rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-xl); background: var(--ds-surface-raised, #fff); box-shadow: 0 6px 24px rgb(17 17 17 / 0.08); }
.field { padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-m); }
.field input:focus-visible { outline: none; }
.field:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 1px var(--ds-ink); }
.step { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border: 1px solid var(--ds-line); border-radius: 999px; background: #fff; font-size: 1.125rem; font-weight: 700; line-height: 1; }
.step:disabled { opacity: 0.4; }
.book-btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.book-btn:hover { background: var(--ds-primary-hover); }
.book-btn:focus-visible, .fit:focus-visible, .step:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.fit { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; padding: 0 0.875rem 0 0.5rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.875rem; font-weight: 600; color: var(--ds-ink); text-align: left; }
.fit[aria-pressed="true"] { border-color: var(--ds-lagoon-deep); background: #fff; }
.fit-mark { display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 999px; background: #fff; }
.fit[aria-pressed="true"] .fit-mark { background: var(--ds-lagoon-deep); color: #fff; }
</style>
