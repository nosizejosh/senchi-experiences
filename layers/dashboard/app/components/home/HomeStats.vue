<script setup lang="ts">
/**
 * Home's cards for a host (#45, D104): bookings, guests, money collected and
 * money that needs attention, from GET /api/host/:slug/home. The badge is the
 * change against the same number of days before; none when there's nothing
 * to compare with.
 */
import type { HomeFigures } from '#layers/shell/types'

const props = defineProps<{ figures: HomeFigures }>()
const route = useRoute()

const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GH', { maximumFractionDigits: 0 })}`

const stats = computed(() => {
  const f = props.figures
  const bookings = `/admin/${route.params.tenant_slug}/bookings`
  return [
    { title: 'Bookings', icon: 'i-lucide-calendar-check', value: String(f.bookings.value), change: f.bookings.change, to: bookings, hint: 'Made in these dates; places let go at checkout not counted' },
    { title: 'Guests', icon: 'i-lucide-users', value: String(f.guests.value), change: f.guests.change, to: bookings, hint: 'People on those bookings' },
    { title: 'Money collected', icon: 'i-lucide-banknote', value: cedis(f.collected.pesewas), change: f.collected.change, to: undefined, hint: 'Payments confirmed and companies\' bank transfers; refunds are not taken off' },
    { title: 'Money needs attention', icon: 'i-lucide-triangle-alert', value: String(f.attention.count), change: null, to: undefined, hint: f.attention.count ? `${cedis(f.attention.pesewas)} on these bookings; 82Brands is looking into it` : 'Nothing open' }
  ]
})
</script>

<template>
  <UPageGrid class="grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 lg:gap-px">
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
