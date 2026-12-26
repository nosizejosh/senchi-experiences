<script setup lang="ts">
/** One open table as a stranger sees it (#935): what, when, with whom, the seats and the price each pays. The slot holds what can be done */
import type { TableCard } from '../../server/utils/aroundData'

defineProps<{ table: TableCard, /** Mine: no "started by" and no price */ mine?: boolean, /** I asked there already: the seats are no longer the point */ asked?: boolean }>()
</script>

<template>
  <li class="table">
    <p class="text-sm">{{ aroundDay(table.date) }}, {{ table.time }}</p>
    <h3 class="text-lg font-extrabold leading-snug">{{ table.what }}</h3>
    <p class="text-sm">with {{ table.partner }}<template v-if="!mine">. Started by {{ table.startedBy }}, here for: {{ table.occasion.toLowerCase() }}</template></p>
    <p v-if="!asked" class="mt-2 flex items-center gap-2 text-sm font-bold">
      <span class="seats" aria-hidden="true"><i v-for="n in table.seats" :key="n" :class="{ 'is-free': n <= table.left }" /></span>
      {{ table.left ? `${table.left} of ${table.seats} seats left` : 'Full' }}
    </p>
    <p v-if="!mine" class="mt-1 font-bold">{{ unitPriceWords({ guestPricePesewas: table.pricePesewas, priceBasis: 'per_person' }) }}</p>
    <slot />
  </li>
</template>

<style scoped>
.table { padding: 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); }
.seats { display: flex; gap: 4px; }
.seats i { width: 1rem; height: 1rem; border: 2px solid var(--ds-lagoon-deep); border-radius: 50%; background: var(--ds-lagoon-deep); }
.seats i.is-free { background: transparent; }
</style>
