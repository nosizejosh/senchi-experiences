<script setup lang="ts">
/**
 * Who lands when (#737, D333; canvas "Near you, next (#540)", B): when
 * flights on a pick-up land close together and sharing saves a car, says who
 * would wait for whom and offers it. Never done unasked: people wait for each
 * other only when whoever books says so. The quote engine then prices the
 * cars; this only works out whether there is something to offer, with the
 * same `shareRides()`. Guest page: no Nuxt UI; loaded with the second arrival.
 */
import { carsFor, isClock, shareRides, together, type Arrival } from '../../shared/utils/pickup'

const props = defineProps<{
  arrivals: Arrival[]
  /** Seats a car; null when not said */
  seats: number | null
  pickup: { bagsPerCar: number, childSeats: number | null } | null
  /** Flights landing within this many minutes can share: System → Planner's; 0 never */
  minutes: number
}>()
defineEmits<{ share: [boolean] }>()

const on = computed(() => props.arrivals.some(a => a.share))
const rides = computed(() => props.seats ? shareRides(props.arrivals.map(a => ({ ...a, share: true as const })), { window: props.minutes, seats: props.seats, bagsPerCar: props.pickup?.bagsPerCar, childSeats: props.pickup?.childSeats }).filter(r => r.length > 1) : [])
const cars = (list: Arrival[]) => carsFor(together(list), props.seats!, props.pickup?.bagsPerCar)
/** Cars sharing saves, over every ride */
const saved = computed(() => rides.value.reduce((n, r) => {
  const list = r.map(i => props.arrivals[i]!)
  return n + list.reduce((m, a) => m + cars([a]), 0) - cars(list)
}, 0))
const lines = computed(() => rides.value.map((r) => {
  const list = r.map(i => props.arrivals[i]!)
  const wait = toMinutes(list.at(-1)!.at) - toMinutes(list[0]!.at)
  const times = list.map(a => a.at)
  return `${times.slice(0, -1).join(', ')} and ${times.at(-1)}: ${wait ? `the ${list[0]!.at} flight waits about ${wait} minutes for the last one` : 'they land together, so nobody waits'}`
}))
const timed = computed(() => props.arrivals.filter(a => isClock(a.at)).length > 1)
</script>

<template>
  <div v-if="on" class="ps" role="group" aria-label="Sharing cars">
    <p class="text-sm"><b>{{ rides.length ? 'Sharing cars.' : 'Nobody shares a car yet.' }}</b> {{ rides.length ? 'Each card says who waits, and for how long.' : timed ? `No flights land within ${minutes} minutes of each other in a way that saves a car, so each has its own.` : 'Add when each flight lands, and I\'ll put the close ones together.' }}</p>
    <button type="button" class="ps-btn mt-2" @click="$emit('share', false)">Give each flight its own car</button>
  </div>
  <div v-else-if="rides.length" class="ps" role="group" aria-label="Share cars">
    <p class="text-sm"><b>Share cars and book {{ saved === 1 ? 'one car' : `${saved} cars` }} fewer?</b> These flights land close together.</p>
    <ul class="mt-1 text-sm">
      <li v-for="l in lines" :key="l">{{ l }}.</li>
    </ul>
    <button type="button" class="ps-btn is-main mt-2" @click="$emit('share', true)">Share the cars</button>
  </div>
</template>

<style scoped>
.ps { padding: 0.75rem 0.875rem; border-radius: 16px; background: var(--ds-surface-tint); color: var(--ds-ink); }
.ps-btn { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.ps-btn.is-main { border-color: transparent; background: var(--ds-primary); color: var(--ds-on-primary); }
.ps-btn:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
</style>
