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
const props = defineProps<{ slug: string, name: string, /** The stay's own weekend nights, for This weekend (#827, D353) */ weekendNights?: number[] | null }>()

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
  /** For adults only, and its cots when it has said (#866, D375) */
  adultsOnly?: boolean
  cots?: number | null
}
interface Fit { slug: string, name: string, days: Array<{ day: number, startTimes: string[] }> }

const route = useRoute()
const router = useRouter()
const TRIP_THEME = 'stay-by-the-volta'
/** The first and the last day people can book from (System → Bookings, #657, #858), kept true while the page stays open (#863) */
const words = useBookingWords().value
const { earliest, latest } = useBookableDays()
/* From the address (the Stays door's, or a shared link); this weekend for two without one (#827) */
const thisWeekend = () => quickAnswers({ earliest: earliest.value, latest: latest.value, weekend: props.weekendNights?.length ? props.weekendNights : words.weekendNights, midweek: words.midweekNights })[0]!.options[0]!
const asked = stayRangeFrom(route.query, { earliest: earliest.value, latest: latest.value })
const when = ref<WhenWho>({ ...asked ?? thisWeekend(), ...whoFrom(route.query) })
/** Said when the day they had can't be booked any more (#863): open past midnight, or past the hour same-day bookings close */
const gone = ref<string | null>(null)
let picked = !!asked
watch(earliest, (first) => {
  const m = movedOn(when.value, first)
  if (!m) return
  when.value = { ...when.value, ...(picked ? m.range : thisWeekend()) }
  gone.value = picked ? m.note : null
})
function chose(v: WhenWho) {
  picked = true
  gone.value = null
  when.value = v
}
const date = computed(() => when.value.date)
const nights = computed(() => when.value.nights)
const guests = computed(() => guestsOf(when.value))
const setNights = (n: number) => { picked = true; when.value = { ...when.value, nights: Math.min(Math.max(n, 1), STAY_NIGHTS_MOST) } }
// The address follows, so a reload or a shared link shows the same price. With its path: /stays/… is an alias, and without one it turns into /experiences/… and the page is drawn again (#950)
watch(when, (v) => {
  router.replace({ path: route.path, query: { ...route.query, children: undefined, cot: undefined, date: v.date, nights: String(v.nights), ...whoQuery(v) } })
})

const line = ref<StayLine | null>(null)
const fits = ref<Fit[]>([])
const loaded = ref(false)
const failed = ref(false)
async function load() {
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

/** Children are coming and it takes adults only (#866, D375) */
const notForChildren = computed(() => !!line.value && !takesChildren(line.value, littleOnes(when.value)))
const cotWords = computed(() => !when.value.cot || line.value?.cots == null ? null : line.value.cots ? 'It has a cot. I\'ll ask your host to put it in your room.' : 'There\'s no cot here, so bring your own.')
const otherStays = computed(() => ({ path: '/', query: { start: 'stays', date: date.value, nights: String(nights.value), ...whoQuery(when.value) } }))
const off = computed(() => !!line.value && ['closed', 'full', 'too_short'].includes(line.value.availability))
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
  path: planPath(TRIP_THEME),
  query: { stay: props.slug, ...(keptCount.value ? { with: Object.entries(kept.value).map(([s, d]) => d ? `${s}@${d}` : s).join(',') } : {}), date: date.value, nights: String(nights.value), ...whoQuery(when.value) }
}))
</script>

<template>
  <div class="space-y-6">
    <section class="book-box" aria-labelledby="book-h">
      <h2 id="book-h" class="font-heading text-xl font-extrabold">Book {{ name }}</h2>
      <WhenWho :model-value="when" class="mt-3" :stay="slug" :name="name" :weekend-nights="weekendNights" @update:model-value="chose" />
      <p class="text-sm font-semibold" :class="{ 'mt-2': gone }" role="status" data-day-gone>{{ gone }}</p>

      <div class="mt-4" aria-live="polite">
        <p v-if="!loaded" class="text-sm text-ds-ink-muted">Checking those nights…</p>
        <p v-else-if="failed" class="text-sm font-semibold text-ds-danger">I couldn't check those nights. Try again in a moment.</p>
        <p v-else-if="!line" class="text-sm font-semibold">This stay isn't open for booking yet.</p>
        <template v-else-if="notForChildren">
          <p class="font-semibold" data-adults-only>{{ name }} is for adults only, so it can't take {{ !when.children ? 'a baby' : when.children === 1 ? 'your child' : `your ${word(when.children)} children` }}.</p>
          <NuxtLink :to="otherStays" class="book-btn mt-3">See stays that take children</NuxtLink>
        </template>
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
          <p v-if="cotWords" class="mt-1 text-sm" data-cot>{{ cotWords }}</p>
          <p v-if="line.availability === 'on_request'" class="mt-1 text-sm font-semibold text-ds-warning">The lodge confirms these nights.</p>
          <NuxtLink :to="bookLink" class="book-btn mt-4">{{ keptCount ? `Book with ${keptCount} ${keptCount === 1 ? 'thing' : 'things'} to do` : 'Book this stay' }}</NuxtLink>
          <p class="mt-2 text-[0.8125rem] text-ds-ink-muted">Nothing to pay yet. You see the whole stay before anything is booked.</p>
        </template>
      </div>
    </section>

    <section v-if="line && !off && !notForChildren && fitDays.length" aria-labelledby="todo-h">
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
.book-btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.book-btn:hover { background: var(--ds-primary-hover); }
.book-btn:focus-visible, .fit:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.fit { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; padding: 0 0.875rem 0 0.5rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.875rem; font-weight: 600; color: var(--ds-ink); text-align: left; }
.fit[aria-pressed="true"] { border-color: var(--ds-lagoon-deep); background: #fff; }
.fit-mark { display: grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 999px; background: #fff; }
.fit[aria-pressed="true"] .fit-mark { background: var(--ds-lagoon-deep); color: #fff; }
</style>
