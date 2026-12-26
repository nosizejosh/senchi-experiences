<script setup lang="ts">
/**
 * The Stays door (#196): "When are you coming?", answered in one line that
 * opens the When and who sheet (#827, D352), then the published stays priced
 * for that by the quote engine (GET /api/stays), as cards four to a row (#226). A card opens the
 * stay's listing (#227) with the same dates and group, where the guest books
 * the stay on its own or keeps things to do around it. Nothing is held or
 * booked here.
 */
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
const allShown = ref(false)
const shownStays = computed(() => allShown.value ? fitting.value : fitting.value.slice(0, 4))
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
      <p class="text-sm text-ds-ink-muted">
        Senchi and the Volta, Ghana
      </p>
      <h1 id="stays-heading" class="mt-3 max-w-xl font-heading text-[2.625rem] font-extrabold leading-[1.04] tracking-[-0.035em] sm:text-6xl">
        When are you coming?
      </h1>
      <p class="mt-3 max-w-xl text-base text-ds-ink-muted">
        Change the nights or who's coming, and I'll show what's free.
      </p>
      <WhenWho :model-value="when" class="mt-5 max-w-md" @update:model-value="chose" />
      <p class="max-w-md text-sm font-semibold" :class="{ 'mt-2': gone }" role="status" data-day-gone>{{ gone }}</p>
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
          <p v-if="fitting.length" class="mt-1 text-sm text-ds-ink-muted">
            Tap a stay to see it, then book it on its own or plan things to do around it.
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
          <Suspense v-if="fitting.length">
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
</style>
