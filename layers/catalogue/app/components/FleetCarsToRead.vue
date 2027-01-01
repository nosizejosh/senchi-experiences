<script setup lang="ts">
/** An owner's cars as 82Brands reads them before a yes (#1118, #1120): each with its price, and who pays for fuel */
import { typeOf, type VehicleType } from '../../shared/utils/fleet'

defineProps<{ cars: FleetCarData[], types: VehicleType[], dayFuel: string }>()
</script>

<template>
  <ul class="divide-y divide-default">
    <li v-for="c in cars" :key="c.id" class="grid gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)]">
      <b class="text-highlighted">{{ c.plate }}</b>
      <span>{{ fleetCarName(c) }}. {{ typeOf(types, c.type).name }}, {{ c.seats }} seats</span>
      <span>{{ carPriceWords(c.price) }}{{ fleetDriving(c.price) }}<template v-if="c.price">. {{ fuelWords(c.price, { dayFuel }) }}</template></span>
    </li>
  </ul>
</template>
