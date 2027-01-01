<script setup lang="ts">
/**
 * The whole drive behind a trip's price (#1121, board 1): from the base and
 * home again, thick where the guest is in the car, hollow where it is empty,
 * dotted while it waits, with the money beside each part. The words say the
 * same, so the line is decoration.
 */
import type { RideLeg, RideSum, RideTerms } from '../../shared/utils/ridePrice'
import type { VehiclePrice } from '../../shared/utils/fleet'

const props = defineProps<{ sum: RideSum, terms: RideTerms, price: VehiclePrice, from: string, to: string }>()
const km = (n: number) => `${Math.round(n)} km`
const share = (p: number) => p === 100 ? 'all of it' : p ? 'half of it' : 'not charged'
const words = (l: RideLeg) => {
  const p = props.price
  return {
    come: `${km(l.amount)} to the guest, empty: ${share(props.terms.comePercent)}`,
    guest: `${km(l.amount)} with the guest${p.mode === 'meter' ? `, and ${formatCedis(p.startPesewas)} to start` : ''}`,
    wait: `${l.amount} ${l.amount === 1 ? 'hour' : 'hours'} waiting, ${p.mode !== 'day' ? formatCedis(p.waitPesewas ?? 0) : ''} an hour`,
    return: `${km(l.amount)} back with the guest`,
    home: `${km(l.amount)} home, empty: ${share(props.terms.homePercent)}`
  }[l.kind]
}
/** Each part with the place it starts from; one of no length isn't driven */
const parts = computed(() => {
  const legs = props.sum.legs.filter(l => l.amount > 0)
  const start = { come: props.terms.base.name, guest: props.from, wait: props.to, return: props.to, home: legs.some(l => l.kind === 'return') ? props.from : props.to }
  return legs.map((l, i) => ({ ...l, at: start[l.kind], first: i === 0 }))
})
const end = computed(() => parts.value.at(-1)?.kind === 'home' ? props.terms.base.name : parts.value.at(-1)?.kind === 'return' ? props.from : props.to)
const LINE: Record<RideLeg['kind'], string> = { come: 'w-2 border-x-2 border-accented bg-default', home: 'w-2 border-x-2 border-accented bg-default', guest: 'w-2 bg-primary', return: 'w-2 bg-primary', wait: 'w-0 border-l-4 border-dotted border-inverted' }
</script>

<template>
  <ol class="text-sm" aria-label="The whole drive">
    <li v-for="p in parts" :key="p.kind">
      <p class="grid grid-cols-[1.25rem_1fr] items-center gap-x-3 font-semibold text-highlighted">
        <span class="size-4 justify-self-center border-4 border-inverted bg-default" :class="p.at === terms.base.name ? 'rounded-xs' : 'rounded-full'" aria-hidden="true" />{{ p.at }}
      </p>
      <p class="grid grid-cols-[1.25rem_1fr_auto] gap-x-3">
        <span class="-my-0.5 h-auto justify-self-center" :class="LINE[p.kind]" aria-hidden="true" />
        <span class="py-2" :class="{ 'text-muted': p.kind === 'come' || p.kind === 'home' }">{{ words(p) }}</span>
        <b class="py-2 whitespace-nowrap">{{ formatCedis(Math.round(p.pesewas / 100) * 100) }}</b>
      </p>
    </li>
    <li class="grid grid-cols-[1.25rem_1fr] items-center gap-x-3 font-semibold text-highlighted">
      <span class="size-4 justify-self-center border-4 border-inverted bg-default" :class="end === terms.base.name ? 'rounded-xs' : 'rounded-full'" aria-hidden="true" />{{ end }}
    </li>
  </ol>
</template>
