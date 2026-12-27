<script setup lang="ts">
/** One trip people can join, as a ticket (#892, D416): its day on the stub in the occasion's colour, its places as dots. The ticket itself is the design system's (DsTicket, #1072). */
import type { OrganiserTrip } from '../../server/utils/openTrips'

const props = defineProps<{ trip: Omit<OrganiserTrip, 'listed'> }>()
const d = computed(() => tripDayParts(props.trip.date))
/** Dots only while they can be counted at a glance */
const dots = computed(() => props.trip.places <= 60 ? busSeats(props.trip.places, props.trip.taken, 0) : [])
</script>

<template>
  <ThemeScope :slug="trip.theme" :tokens="(trip.tokens as ThemeTokens)" class="scope">
    <NuxtLink :to="`/g/${trip.code}`" class="ticket-link" data-trip>
      <DsTicket class="ticket">
        <template #stub>
          <span class="stub"><span>{{ d.day }}</span><b>{{ d.date }}</b><span>{{ d.month }}</span></span>
        </template>
        <span class="body">
          <span class="block text-[1.0625rem] font-extrabold leading-snug">{{ trip.title }}</span>
          <span v-if="trip.stops" class="mt-0.5 block text-sm">{{ trip.stops }}</span>
          <span v-if="dots.length" class="dots" aria-hidden="true"><i v-for="(s, i) in dots" :key="i" :class="{ t: s === 'taken' }" /></span>
          <span class="mt-2 block text-sm font-bold">{{ trip.state === 'full' ? 'Full' : `${placesLeftWords(trip.left)} · join by ${tripDayShort(trip.until)}` }}</span>
          <span class="mt-0.5 block text-sm">{{ openPriceWords(trip.price) }}</span>
        </span>
      </DsTicket>
    </NuxtLink>
  </ThemeScope>
</template>

<style scoped>
/* The page's own ground shows through the notches, not the occasion's */
.scope.theme-scope { background: none; }
.ticket-link { display: block; border-radius: 18px; color: var(--ds-ink); font-family: var(--ds-font-sans); }
/* The stub's colour is part of the ticket's own fill, so it stops at the notch as the outline does */
.ticket { --tk-stub: 76px; --tk-radius: 18px; --tk-line: var(--ds-line-strong); --tk-fill: linear-gradient(90deg, var(--theme-accent) calc(var(--tk-stub) - 2px), #fff 0); }
.stub { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 0.875rem 0.25rem; color: var(--theme-accent-ink); font-size: 0.875rem; font-weight: 700; line-height: 1.3; }
.stub b { font-size: 1.875rem; font-weight: 800; line-height: 1.05; letter-spacing: -0.03em; }
.body { display: block; padding: 0.875rem; }
.dots { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 0.625rem; }
.dots i { width: 9px; height: 9px; border: 1.5px solid var(--ds-line-strong); border-radius: 50%; }
.dots i.t { border-color: var(--theme-accent); background: var(--theme-accent); }
.ticket-link:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
