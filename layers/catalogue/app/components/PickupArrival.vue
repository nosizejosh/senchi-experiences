<script setup lang="ts">
/**
 * One arrival on an airport pick-up (#540, D262; canvas "Near you, next
 * (#540)", A): the flight number, when it lands (Ghana time), people,
 * children's seats and big bags, and the car or cars the quote engine priced
 * for it. The planner shows one per arrival as the day's first stops, and one
 * per flight home on a drop-off (#644, D298), with when its car leaves. The
 * shared plan's own flight sheet uses the same fields without a price.
 * Guest page: no Nuxt UI; loaded only when a pick-up is in the plan.
 */
import type { Arrival } from '../../shared/utils/pickup'

const props = defineProps<{
  arrival: Arrival
  /** 0 first */
  index: number
  label: string
  partnerName: string | null
  /** The most people this arrival can have: the group less the other arrivals */
  maxPeople: number
  /** Children's seats the partner has; null when not said */
  childSeatsMax: number | null
  /** The quote engine's line for this arrival */
  amountPesewas: number | null
  note: string | null
  pricing: boolean
  /** Big bags one arrival can bring: System → Planner's (#661) */
  maxBags: number
  /** The trip's days to land on, when it has nights */
  days: Array<{ day: number, label: string }> | null
  /** The landing time on the guest's own clock, e.g. "17:20"; null when it's Ghana's */
  theirTime: string | null
  /** The day it's on now, when it doesn't say one itself: a flight home's is the trip's last (#644) */
  onDay?: number
  /** A flight home: when its car leaves ("17:10"), once the time is known (#644) */
  carAt?: string | null
  /** Why the flight home doesn't fit the trip */
  problem?: string | null
  /** A member's own flight on a shared plan: no price, driver or remove (#644) */
  own?: boolean
}>()
const out = computed(() => !!props.arrival.out)
const emit = defineEmits<{ change: [Arrival], remove: [] }>()

const id = useId()
const flight = ref(props.arrival.flight)
watch(() => props.arrival.flight, (f) => { if (normaliseFlight(flight.value) !== f) flight.value = f })
const flightProblem = ref<string | null>(null)
function setFlight() {
  const text = flight.value.trim()
  const f = normaliseFlight(text)
  flightProblem.value = text && !f ? 'That doesn\'t look like a flight number. Try it like KL 589.' : null
  if (f) flight.value = f
  if ((f ?? '') !== props.arrival.flight) emit('change', { ...props.arrival, flight: f ?? '' })
}
const setAt = (e: Event) => {
  const at = (e.target as HTMLInputElement).value
  if (at !== props.arrival.at && (at === '' || isClock(at))) emit('change', { ...props.arrival, at })
}
const setDay = (day: number) => emit('change', { ...props.arrival, day })
const seatsCap = computed(() => Math.min(props.arrival.people, props.childSeatsMax ?? props.arrival.people))
function step(key: 'people' | 'childSeats' | 'bags', by: number) {
  const a = { ...props.arrival }
  if (key === 'people') {
    a.people = Math.min(Math.max(1, a.people + by), Math.max(1, props.maxPeople))
    a.childSeats = Math.min(a.childSeats, a.people)
  }
  else if (key === 'childSeats') a.childSeats = Math.min(Math.max(0, a.childSeats + by), seatsCap.value)
  else a.bags = Math.min(Math.max(0, a.bags + by), props.maxBags)
  emit('change', a)
}
const missing = computed(() => arrivalMissing(props.arrival))
const STEPPERS = [
  { key: 'people', label: 'People' },
  { key: 'childSeats', label: 'Children\'s seats' },
  { key: 'bags', label: 'Big bags' }
] as const
const canUp = (key: 'people' | 'childSeats' | 'bags') => key === 'people' ? props.arrival.people < props.maxPeople : key === 'childSeats' ? props.arrival.childSeats < seatsCap.value : props.arrival.bags < props.maxBags
const canDown = (key: 'people' | 'childSeats' | 'bags') => key === 'people' ? props.arrival.people > 1 : props.arrival[key] > 0
const seatsLine = computed(() => props.childSeatsMax === 0 ? 'This driver has no children\'s seats. For one, use Ask a person at the top.' : props.childSeatsMax != null && props.arrival.childSeats >= props.childSeatsMax && props.arrival.people > props.childSeatsMax ? `This driver has ${props.childSeatsMax === 1 ? '1 children\'s seat' : `${props.childSeatsMax} children's seats`}. For more, use Ask a person at the top.` : null)
</script>

<template>
  <div class="pk" role="group" :aria-labelledby="`${id}-h`">
    <p class="pk-eyebrow">{{ own ? (out ? 'Your flight home' : 'Your flight in') : out ? 'Airport drop-off' : 'Airport pick-up' }}<template v-if="partnerName"> · {{ partnerName }}</template><template v-if="index > 0"> · {{ out ? 'flight' : 'arrival' }} {{ index + 1 }}</template></p>
    <p :id="`${id}-h`" class="mt-0.5 font-bold">{{ label }}</p>
    <p class="text-[0.8125rem] text-theme-muted"><template v-if="own">You and the organisers see it, nobody else on the plan. The organisers book the cars from it.</template><template v-else-if="!out">Your driver tracks the flight and meets you at arrivals.</template><template v-else-if="carAt && !problem">The car leaves at <b>{{ carAt }}</b>, in time to check in.</template><template v-else>Tell me when your flight leaves, and I'll work out when the car has to go.</template></p>
    <p v-if="problem" class="mt-1 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    <div class="pk-row mt-3">
      <label class="pk-field">
        <span class="pk-label">Flight number</span>
        <input v-model="flight" type="text" class="pk-input" placeholder="KL 589" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" :aria-invalid="!!flightProblem" :aria-describedby="flightProblem ? `${id}-fp` : undefined" @blur="setFlight" @keydown.enter.prevent="setFlight">
      </label>
      <label class="pk-field">
        <span class="pk-label">{{ out ? 'Leaves' : 'Lands' }}, Ghana time</span>
        <input type="time" class="pk-input" :value="arrival.at" step="300" @change="setAt">
      </label>
    </div>
    <p v-if="flightProblem" :id="`${id}-fp`" class="mt-1 text-sm font-semibold text-ds-danger" role="alert">{{ flightProblem }}</p>
    <p v-if="theirTime && arrival.at" class="mt-1 text-[0.8125rem] text-theme-muted">That's {{ theirTime }} on your phone's clock.</p>
    <div v-if="days" class="mt-2 flex flex-wrap gap-2" role="group" :aria-label="out ? `Which day flight ${index + 1} leaves` : `Which day arrival ${index + 1} lands`">
      <button v-for="d in days" :key="d.day" type="button" class="pk-chip" :aria-pressed="(onDay ?? arrival.day ?? 0) === d.day" @click="setDay(d.day)">{{ d.label }}</button>
    </div>
    <ul class="pk-steps mt-3">
      <li v-for="s in STEPPERS" :key="s.key" class="pk-step">
        <span :id="`${id}-${s.key}`" class="text-sm font-semibold">{{ s.label }}</span>
        <span class="flex items-center gap-3">
          <button type="button" class="pk-btn" :disabled="!canDown(s.key)" :aria-label="`Fewer: ${s.label.toLowerCase()}`" @click="step(s.key, -1)">−</button>
          <b class="w-6 text-center tabular-nums" aria-live="polite"><span class="sr-only">{{ s.label }}: </span>{{ arrival[s.key] }}</b>
          <button type="button" class="pk-btn" :disabled="!canUp(s.key)" :aria-label="`More: ${s.label.toLowerCase()}`" @click="step(s.key, 1)">+</button>
        </span>
      </li>
    </ul>
    <p v-if="seatsLine" class="mt-2 text-[0.8125rem]">{{ seatsLine }}</p>
    <p v-if="!own" class="mt-3 text-sm">
      <template v-if="amountPesewas === 0 && note"><b>No car of its own to pay for</b> · {{ note }}</template>
      <template v-else-if="amountPesewas != null"><b>{{ formatCedis(amountPesewas) }}</b><template v-if="note"> · {{ note }}</template></template>
      <span v-else-if="pricing" class="text-theme-muted">Pricing…</span>
      <template v-else-if="note">{{ note }}</template>
    </p>
    <p v-if="missing" class="mt-1 text-sm font-semibold">{{ missing }} {{ own ? 'to save it' : 'to book' }}.</p>
    <button v-if="!own" type="button" class="mt-2 text-sm font-semibold underline" @click="emit('remove')">{{ index > 0 ? (out ? 'Remove this flight' : 'Remove this arrival') : out ? 'Remove the drop-off' : 'Remove the pick-up' }}</button>
  </div>
</template>

<style scoped>
.pk { position: relative; padding: 0.875rem 1rem; border: 1px solid var(--ds-line-strong); border-radius: 16px; background: #fff; }
.pk-eyebrow { font-size: 0.6875rem; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ds-ink-muted); }
.pk-row { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.625rem; }
@media (min-width: 640px) { .pk-row { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
.pk-field { display: flex; flex-direction: column; gap: 0.25rem; min-width: 0; }
.pk-label { font-size: 0.75rem; font-weight: 700; color: var(--ds-ink-muted); }
.pk-input { min-height: 44px; width: 100%; padding: 0 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 12px; background: #fff; color: var(--ds-ink); font-weight: 700; font-size: 1rem; }
.pk-input[aria-invalid='true'] { border-color: var(--ds-danger); }
.pk-steps { border-radius: 12px; background: var(--ds-surface-muted); }
.pk-step { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.375rem 0.75rem; }
.pk-step + .pk-step { border-top: 1px solid var(--ds-line); }
.pk-btn { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 999px; border: 1px solid var(--ds-line-strong); background: #fff; font-weight: 800; font-size: 1.125rem; line-height: 1; color: var(--ds-ink); }
.pk-btn:disabled { opacity: 0.4; }
.pk-chip { min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.pk-chip[aria-pressed='true'] { border-color: var(--ds-ink); background: var(--ds-surface-tint); }
.pk input:focus-visible, .pk button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
