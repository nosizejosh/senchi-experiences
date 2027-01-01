<script setup lang="ts">
/**
 * A public hunt on its product's page, before anyone buys (#1114, #1336;
 * canvas "Hunts by the ticket", Its page): the day, the least number as the
 * headline until it is reached, what happens if it isn't, then how many
 * tickets. The price is the product's and the total is the quote engine's;
 * the Book sheet does the rest, as for any booking.
 */
import { needWords } from '../../shared/utils/huntTicket'
import { bookingStaff, quoteHunt, type HuntQuote } from '../composables/useHuntTicket'
import { huntError } from '../composables/useHunt'
import type { PublicHunt } from '../../server/utils/huntCard'

const props = defineProps<{ hunt: PublicHunt, slug: string, name: string, /** One player's, as the product's page has it */ pricePesewas: number | null, maxGuests: number | null }>()
/** The occasion a hunt is booked under: a day out */
const HUNT_THEME = 'lake-day-out'
const day = (iso: string, long = false) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', ...(long ? { year: 'numeric' as const } : {}), timeZone: 'UTC' })
const by = computed(() => `${day(props.hunt.decideAt.slice(0, 10))}, ${props.hunt.decideAt.slice(11, 16)}`)
const most = computed(() => Math.min(props.hunt.left, props.maxGuests ?? props.hunt.left))
const n = ref(Math.min(2, Math.max(1, most.value)))
const ticket = (x: number) => x === 1 ? '1 ticket' : `${x} tickets`
const config = useRuntimeConfig().public

/* The total for this many, from the quote engine (D39): asked again as the number changes, and the same one the sheet books */
const request = computed(() => ({ theme: HUNT_THEME, date: props.hunt.onDate, guests: n.value, stops: [props.slug] }))
const quote = ref<HuntQuote | null>(null)
const problem = ref('')
const sheet = ref(false)
let asked = 0
async function price() {
  const mine = ++asked
  quote.value = null
  problem.value = ''
  try {
    const q = await quoteHunt(request.value)
    if (mine === asked) quote.value = q
  }
  catch (e) { if (mine === asked) problem.value = huntError(e) }
}
/** Before booking opens to guests a sys-admin can still book, to test it (D69) */
const staff = ref(false)
const ready = ref(false)
onMounted(async () => {
  ready.value = true
  if (most.value > 0) price()
  if (!config.bookingOpen) staff.value = await bookingStaff()
})
function step(by: number) {
  n.value += by
  price()
}
const emit = defineEmits<{ changed: [] }>()
function closed(stale: boolean) {
  sheet.value = false
  if (stale) emit('changed')
}
const mayBook = computed(() => !!config.bookingOpen || staff.value)
</script>

<template>
  <section class="sale" aria-labelledby="hunt-sale">
    <p class="tags"><span>Open to anyone</span><span>18 and over</span></p>
    <p class="mt-3">{{ hunt.treasures }} treasures, teams of {{ hunt.teamPeople }}. Come with friends or on your own.</p>
    <HuntThanks v-if="hunt.sponsor" class="mt-4" :sponsor="hunt.sponsor" />
    <p class="mt-4 text-lg font-extrabold">{{ day(hunt.onDate, true) }}</p>
    <p>Starts {{ hunt.starts }}, ends {{ hunt.ends }}</p>
    <p v-if="hunt.prize" class="mt-3"><b>The prize:</b> {{ hunt.prize }}</p>

    <div class="need">
      <h2 id="hunt-sale" class="text-xl font-extrabold">{{ hunt.on ? 'It\'s on' : needWords(hunt.sold, hunt.least) }}</h2>
      <HuntDots v-if="!hunt.on" class="mt-3" :sold="hunt.sold" :least="hunt.least" />
      <p class="mt-2">{{ hunt.sold }} {{ hunt.sold === 1 ? 'has' : 'have' }} a ticket. <template v-if="!hunt.on">It goes ahead with {{ hunt.least }}, and there's</template><template v-else>There's</template> room for {{ hunt.sold + hunt.left }}.</p>
    </div>
    <template v-if="!hunt.on">
      <h3 class="mt-4 font-extrabold">If there aren't {{ hunt.least }} by {{ by }}</h3>
      <p v-if="hunt.ifShort === 'move' && hunt.moveTo" class="mt-1">It moves to {{ day(hunt.moveTo) }}, same time, and your ticket moves with it. If that day doesn't suit you, tell me and all your money goes back.</p>
      <p v-else class="mt-1">It's off, and all your money goes back.</p>
      <p class="mt-2 text-sm">You pay now. I tell you by text or email on {{ day(hunt.decideAt.slice(0, 10)) }}, whichever way it goes.</p>
    </template>

    <div v-if="most > 0" class="buy">
      <div class="flex items-center justify-between gap-3">
        <p><b class="text-lg">{{ formatCedis(pricePesewas) }} a player</b><span class="block text-sm text-theme-muted">{{ hunt.left === 1 ? '1 place' : `${hunt.left} places` }} left</span></p>
        <div class="flex items-center gap-3" role="group" aria-label="How many tickets">
          <button type="button" class="step" aria-label="One fewer" :disabled="!ready || n <= 1" @click="step(-1)">−</button>
          <b class="min-w-6 text-center text-lg" aria-live="polite">{{ n }}</b>
          <button type="button" class="step" aria-label="One more" :disabled="!ready || n >= most" @click="step(1)">+</button>
        </div>
      </div>
      <button type="button" class="main mt-3" :disabled="!quote?.bookable || !mayBook" @click="sheet = true">Get {{ ticket(n) }}<template v-if="quote?.totalPesewas != null">, {{ formatCedis(quote.totalPesewas) }}</template></button>
      <p v-if="!config.bookingOpen" class="mt-2 text-sm">Booking opens in {{ config.bookingOpensText }}.</p>
      <p v-if="problem" class="mt-2 font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    </div>
    <p v-else class="need font-bold">Every place is taken.</p>

    <LazyBookSheet
      v-if="sheet && quote"
      :request="request"
      :times="{}"
      :title="name"
      :when="`${day(hunt.onDate, true)}, ${hunt.starts}`"
      :lines="[{ time: hunt.starts, label: `${name}, ${ticket(n)}`, partner: null, day: null }]"
      :quote="quote"
      :staff="staff && !config.bookingOpen"
      @close="closed"
    />
  </section>
</template>

<style scoped>
.tags { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.tags span { display: inline-flex; align-items: center; min-height: 28px; padding: 0 0.6875rem; border-radius: 999px; background: var(--ds-calm); color: var(--ds-ink); font-size: 0.8125rem; font-weight: 700; }
.need { margin-top: 1.25rem; padding: 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-muted); color: var(--ds-ink); }
.buy { margin-top: 1.25rem; padding-top: 1rem; border-top: 1px solid var(--ds-line); }
.step { display: grid; place-items: center; width: 44px; height: 44px; border: 1px solid var(--ds-line-strong); border-radius: 50%; background: #fff; font-size: 1.25rem; font-weight: 700; color: var(--ds-ink); }
.step:disabled { border-color: var(--ds-line); color: var(--ds-ink-muted); }
.main { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: 999px; background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.main:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
