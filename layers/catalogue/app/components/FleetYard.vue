<script setup lang="ts">
/** What guests can choose from an owner's cars (#1118, D419, D527): a bay for each car, in the groups a guest picks from; a dotted one can't go today */
import { carPriceWords, typeOf, type FleetChoice, type VehicleType } from '../../shared/utils/fleet'

defineProps<{ choices: FleetChoice[], types: VehicleType[] }>()
const freeWords = (c: FleetChoice) => c.free === c.cars.length ? c.free === 1 ? 'It can go' : c.free === 2 ? 'Both can go' : `All ${c.free} can go` : c.free ? `${c.free} of ${c.cars.length} can go` : c.cars.length === 1 ? 'It can\'t go' : 'None can go'
</script>

<template>
  <ul class="grid gap-px overflow-hidden rounded-xl bg-default sm:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]">
    <li v-for="c in choices" :key="c.cars[0]" class="flex flex-col gap-2 bg-elevated p-4">
      <div>
        <h3 class="font-semibold text-highlighted">
          {{ typeOf(types, c.type).name }}, {{ c.seats }} {{ c.seats === 1 ? 'seat' : 'seats' }}
        </h3>
        <p class="text-sm text-muted">
          {{ carPriceWords(c.price) }}
        </p>
      </div>
      <div class="mt-auto flex flex-wrap">
        <span v-for="(ok, i) in c.goes" :key="c.cars[i]" class="flex h-12 items-end border-r-2 border-default px-2 pb-1 first:border-l-2"><FleetCarIcon :kind="typeOf(types, c.type).kind" :goes="ok" :height="22" /></span>
      </div>
      <p class="text-sm font-semibold">
        {{ freeWords(c) }}
      </p>
    </li>
  </ul>
</template>
