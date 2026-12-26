<script setup lang="ts">
/**
 * One open table (#935, D388). To a stranger: the day and part of it, what
 * kind of thing, who started it, the seats and about what each pays. To its
 * own people (`told`): what it is, when, with whom and the price.
 */
import type { TableCard } from '../../server/utils/aroundData'

defineProps<{ table: TableCard, /** Mine: no "started by" and no price */ mine?: boolean, /** I asked there already: the seats are no longer the point */ asked?: boolean }>()
</script>

<template>
  <li class="table">
    <template v-if="table.told">
      <p class="text-sm">{{ aroundDay(table.date) }}, {{ table.told.time }}</p>
      <h3 class="text-lg font-extrabold leading-snug">{{ table.told.what }}</h3>
      <p class="text-sm">with {{ table.told.partner }}<template v-if="!mine">. Started by {{ table.startedBy }}, here for: {{ table.occasion.toLowerCase() }}</template></p>
    </template>
    <template v-else>
      <h3 class="text-lg font-extrabold leading-snug">{{ aroundDay(table.date) }}, in the {{ table.part }}</h3>
      <p class="text-sm">{{ table.kind }}. Started by {{ table.startedBy }}, here for: {{ table.occasion.toLowerCase() }}</p>
    </template>
    <p v-if="!asked" class="mt-2 flex items-center gap-2 text-sm font-bold">
      <span class="seats" aria-hidden="true"><i v-for="n in table.seats" :key="n" :class="{ 'is-free': n <= table.left }" /></span>
      {{ table.left ? `${table.left} of ${table.seats} seats left` : 'Full' }}
    </p>
    <p v-if="!mine" class="mt-1 font-bold">{{ table.told ? '' : 'About ' }}{{ unitPriceWords({ guestPricePesewas: table.told?.pricePesewas ?? table.aboutPesewas, priceBasis: 'per_person' }) }}</p>
    <slot />
  </li>
</template>

<style scoped>
.table { padding: 1rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); }
.seats { display: flex; gap: 4px; }
.seats i { width: 1rem; height: 1rem; border: 2px solid var(--ds-lagoon-deep); border-radius: 50%; background: var(--ds-lagoon-deep); }
.seats i.is-free { background: transparent; }
</style>
