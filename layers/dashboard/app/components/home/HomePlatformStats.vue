<script setup lang="ts">
/**
 * 82Brands Home's cards (#524, D188): bookings and money collected across all
 * hosts, 82Brands' margin, payouts due to partners and money that needs
 * attention, from GET /api/admin/platform/home. The badge is the change
 * against the same number of days before; none when there's nothing to
 * compare with.
 */
import type { PlatformHomeFigures } from '#layers/shell/types'

const props = defineProps<{ figures: PlatformHomeFigures }>()
const route = useRoute()

const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GH', { maximumFractionDigits: 0 })}`

const stats = computed(() => {
  const f = props.figures
  const system = `/admin/${route.params.tenant_slug}/system`
  // Only once 82Brands charges a host one (#807)
  const charged = [f.margin.commissionPesewas ? `${cedis(f.margin.commissionPesewas)} commission` : '', f.margin.subscriptionPesewas ? `${cedis(f.margin.subscriptionPesewas)} subscription` : ''].filter(Boolean).join(' and ')
  return [
    { title: 'Bookings', icon: 'i-lucide-calendar-check', value: String(f.bookings.value), change: f.bookings.change, to: undefined, hint: 'Made in these dates, across all hosts; places let go at checkout not counted' },
    { title: 'Money collected', icon: 'i-lucide-banknote', value: cedis(f.collected.pesewas), change: f.collected.change, to: `${system}/payments`, hint: 'Payments confirmed and companies\' bank transfers, all hosts; refunds are not taken off' },
    { title: 'Our margin', icon: 'i-lucide-percent', value: cedis(f.margin.pesewas), change: f.margin.change, to: undefined, hint: `Guest price less partner net and offer codes, before Paystack fees${charged ? `; ${charged} charged to hosts included` : ''}` },
    { title: 'Payouts due', icon: 'i-lucide-hand-coins', value: cedis(f.payoutsDue.pesewas), change: null, to: undefined, hint: f.payoutsDue.count ? `${f.payoutsDue.count} payout${f.payoutsDue.count === 1 ? '' : 's'} to partners and hosts not yet paid` : 'Nothing owed' },
    { title: 'Money needs attention', icon: 'i-lucide-triangle-alert', value: String(f.attention.count), change: null, to: `${system}/payments`, hint: f.attention.count ? `${cedis(f.attention.pesewas)} on these bookings` : 'Nothing open' }
  ]
})
</script>

<template>
  <UPageGrid class="grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-6 lg:gap-px">
    <UPageCard
      v-for="stat in stats"
      :key="stat.title"
      :icon="stat.icon"
      :title="stat.title"
      :description="stat.hint"
      :to="stat.to"
      variant="subtle"
      :ui="{
        container: 'gap-y-1.5',
        wrapper: 'items-start',
        leading: 'p-2.5 rounded-full bg-primary/10 ring ring-inset ring-primary/25 flex-col',
        title: 'font-normal text-muted text-xs uppercase',
        description: 'text-xs hidden sm:block'
      }"
      class="lg:rounded-none first:rounded-l-lg last:rounded-r-lg hover:z-1"
    >
      <div class="flex items-center gap-2">
        <span class="text-2xl font-semibold text-highlighted tabular-nums" :class="stat.title === 'Money needs attention' && figures.attention.count ? 'text-error' : ''">
          {{ stat.value }}
        </span>
        <UBadge
          v-if="stat.change !== null"
          :color="stat.change >= 0 ? 'success' : 'error'"
          variant="subtle"
          class="text-xs"
          :aria-label="`${stat.change >= 0 ? 'Up' : 'Down'} ${Math.abs(stat.change)}% on the days before`"
        >
          {{ stat.change > 0 ? '+' : '' }}{{ stat.change }}%
        </UBadge>
      </div>
    </UPageCard>
  </UPageGrid>
</template>
