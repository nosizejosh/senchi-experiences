<script setup lang="ts">
/** What a booking cost to win, and the most it may, in one line of figures (#1097): the same for a product on a channel and for one campaign */
import type { CostOfWinning } from '../../shared/measures/channelCost'
import { measureWords } from '../../shared/measures/sums'

const props = defineProps<{ cost: CostOfWinning, maxPercent: number, leastBookings: number }>()
const cedis = (n: number | null) => measureWords({ value: n, unit: 'pesewas' })
const WHY = computed(() => ({
  needs_spend: 'A day it ran has no spend entered.',
  few_bookings: `Its product has ${props.cost.eachOf} ${props.cost.eachOf === 1 ? 'booking' : 'bookings'} so far, and needs ${props.leastBookings} before anyone can say what one leaves us.`,
  no_product: 'Its product isn\'t there any more.'
}))
const spent = computed(() => props.cost.spentPesewas == null ? 'Not known' : cedis(props.cost.spentPesewas))
const each = computed(() => props.cost.spentPesewas == null ? 'Not known' : props.cost.costPesewas != null ? cedis(props.cost.costPesewas) : props.cost.spentPesewas ? `Over ${cedis(props.cost.spentPesewas)}, none won yet` : 'None yet')
</script>

<template>
  <div class="space-y-1">
    <dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
      <div><dt class="text-muted">Spent</dt><dd class="font-medium tabular-nums text-highlighted">{{ spent }}</dd></div>
      <div><dt class="text-muted">Bookings won</dt><dd class="font-medium tabular-nums text-highlighted">{{ cost.won }}</dd></div>
      <div><dt class="text-muted">Cost to win one</dt><dd class="font-medium tabular-nums text-highlighted" data-cost>{{ each }}</dd></div>
      <div><dt class="text-muted">The most it may cost</dt><dd class="font-medium tabular-nums text-highlighted" data-limit>{{ cost.limitPesewas == null ? 'Not known yet' : cedis(cost.limitPesewas) }}</dd></div>
    </dl>
    <p v-if="cost.why" class="text-sm text-warning">{{ WHY[cost.why] }}</p>
    <p v-if="cost.eachPesewas != null" class="text-xs text-muted">{{ maxPercent }}% of the {{ cedis(cost.eachPesewas) }} a booking of it leaves us, on average over {{ cost.eachOf }}.</p>
  </div>
</template>
