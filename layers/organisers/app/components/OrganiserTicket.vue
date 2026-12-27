<script setup lang="ts">
/** One trip people can join, as a ticket (#892, D416): its day on the stub in the occasion's colour, its places as dots. */
import type { OrganiserTrip } from '../../server/utils/openTrips'

const props = defineProps<{ trip: Omit<OrganiserTrip, 'listed'> }>()
const d = computed(() => tripDayParts(props.trip.date))
/** Dots only while they can be counted at a glance */
const dots = computed(() => props.trip.places <= 60 ? busSeats(props.trip.places, props.trip.taken, 0) : [])
</script>

<template>
  <ThemeScope :slug="trip.theme" :tokens="(trip.tokens as ThemeTokens)" as="div">
    <NuxtLink :to="`/g/${trip.code}`" class="ticket" data-trip>
      <span class="stub"><span>{{ d.day }}</span><b>{{ d.date }}</b><span>{{ d.month }}</span></span>
      <span class="body">
        <span class="block text-[1.0625rem] font-extrabold leading-snug">{{ trip.title }}</span>
        <span v-if="trip.stops" class="mt-0.5 block text-sm">{{ trip.stops }}</span>
        <span v-if="dots.length" class="dots" aria-hidden="true"><i v-for="(s, i) in dots" :key="i" :class="{ t: s === 'taken' }" /></span>
        <span class="mt-2 block text-sm font-bold">{{ trip.state === 'full' ? 'Full' : `${placesLeftWords(trip.left)} · join by ${tripDayShort(trip.until)}` }}</span>
        <span class="mt-0.5 block text-sm">{{ openPriceWords(trip.price) }}</span>
      </span>
    </NuxtLink>
  </ThemeScope>
</template>

<style scoped>
.ticket { display: flex; overflow: hidden; border: 1px solid var(--ds-line-strong); border-radius: 18px; background: #fff; color: var(--ds-ink); font-family: var(--ds-font-sans); }
.stub { display: flex; width: 4.75rem; flex: none; flex-direction: column; align-items: center; gap: 1px; padding: 0.875rem 0.25rem; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 0.875rem; font-weight: 700; line-height: 1.3; }
.stub b { font-size: 1.875rem; font-weight: 800; line-height: 1.05; letter-spacing: -0.03em; }
.body { flex: 1; min-width: 0; padding: 0.875rem; border-left: 2px dashed var(--ds-line-strong); }
.dots { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 0.625rem; }
.dots i { width: 9px; height: 9px; border: 1.5px solid var(--ds-line-strong); border-radius: 50%; }
.dots i.t { border-color: var(--theme-accent); background: var(--theme-accent); }
.ticket:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
