<script setup lang="ts">
/**
 * Gift card monthly totals for Finance (#538, D170, D227), in System → Gift
 * cards and codes: by month, what was sold (and the taxes in it), given as
 * referral rewards, spent, refunded back onto cards, refunded to buyers,
 * expired and held at the month's end, with a CSV for Money OS. Totals only.
 */
import { staffCedis } from '../../shared/utils/staff'
import type { CardMonth } from '../../shared/utils/cardTotals'

const monthOf = (back: number) => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - back)
  return d.toISOString().slice(0, 7)
}
const from = ref(monthOf(5))
const to = ref(monthOf(0))
const valid = computed(() => /^\d{4}-\d{2}$/.test(from.value) && /^\d{4}-\d{2}$/.test(to.value) && from.value <= to.value)
const query = computed(() => ({ from: from.value, to: to.value }))
const { data, error, status } = await useFetch<{ rows: CardMonth[] }>('/api/admin/gift-cards/monthly', { query, immediate: valid.value, watch: [query], key: 'admin-card-monthly' })
const csvUrl = computed(() => `/api/admin/gift-cards/monthly?from=${from.value}&to=${to.value}&format=csv`)
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const COLS: Array<{ key: keyof CardMonth, label: string, money: boolean }> = [
  { key: 'cardsSold', label: 'Cards sold', money: false },
  { key: 'soldPesewas', label: 'Sold', money: true },
  { key: 'saleTaxesPesewas', label: 'Taxes in sales', money: true },
  { key: 'rewardsPesewas', label: 'Referral rewards', money: true },
  { key: 'spentPesewas', label: 'Spent', money: true },
  { key: 'refundedBackPesewas', label: 'Refunded back', money: true },
  { key: 'refundedToBuyersPesewas', label: 'Refunded to buyers', money: true },
  { key: 'taxesRefundedPesewas', label: 'Taxes refunded', money: true },
  { key: 'expiredPesewas', label: 'Expired', money: true },
  { key: 'heldPesewas', label: 'Held at month end', money: true },
  { key: 'saleFeesPesewas', label: 'Paystack fees (est.)', money: true }
]
const rows = computed(() => data.value?.rows ?? [])
</script>

<template>
  <section class="space-y-2" aria-labelledby="card-monthly-h">
    <h2 id="card-monthly-h" class="text-sm font-semibold text-highlighted">Monthly totals for Finance</h2>
    <p class="text-sm text-muted">Totals only, never a code or a buyer. Download the CSV for Money OS (hub/experiences).</p>
    <div class="flex flex-wrap items-end gap-2">
      <UFormField label="From" name="card-from">
        <UInput v-model="from" type="month" class="w-40" />
      </UFormField>
      <UFormField label="To" name="card-to">
        <UInput v-model="to" type="month" class="w-40" />
      </UFormField>
      <UButton :to="csvUrl" external label="CSV" icon="i-lucide-sheet" color="neutral" variant="outline" :disabled="!valid" />
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="Could not load the totals" :description="error.statusMessage || error.message" />
    <USkeleton v-else-if="status === 'pending'" class="h-24 w-full" />
    <div v-else class="overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Monthly totals">
      <table class="w-full text-sm">
        <thead class="bg-elevated/50 text-left text-xs text-muted">
          <tr>
            <th class="px-3 py-2 font-normal">Month</th>
            <th v-for="c in COLS" :key="c.key" class="px-3 py-2 text-right font-normal whitespace-nowrap">{{ c.label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.month" class="border-t border-default">
            <td class="px-3 py-1.5 whitespace-nowrap">{{ monthLabel(r.month) }}<UBadge v-if="!r.addsUp" color="warning" variant="subtle" size="sm" class="ml-1">check</UBadge></td>
            <td v-for="c in COLS" :key="c.key" class="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{{ c.money ? staffCedis(r[c.key] as number) : r[c.key] }}<span v-if="c.key === 'expiredPesewas' && r.cardsExpired" class="block text-xs text-muted">{{ r.cardsExpired }} {{ r.cardsExpired === 1 ? 'card' : 'cards' }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="text-xs text-muted">Sold: cards bought and issued that month (taxes in sales: only while cards are taxed at the sale). Spent, refunded back (booking refunds onto cards) and refunded to buyers: by the day it happened; a refund to a buyer that Paystack turned down is taken back in the month it was turned down, with its taxes. Expired: what was left on cards whose use-by date fell that month and has passed. Held: on cards still valid after the month's last day; this month's is so far, on cards still valid today. A refund back onto an expired card brings it back: the months since its use-by date move (expired goes down, held goes up). Paystack fees: on the cards sold that month, at the fee then in force; a refund to a buyer doesn't bring it back, and Reports counts none when the card is spent. "check" marks a month whose movements don't add up to its change in what's held.</p>
  </section>
</template>
