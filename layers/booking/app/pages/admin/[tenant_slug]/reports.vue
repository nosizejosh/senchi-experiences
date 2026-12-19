<script setup lang="ts">
/**
 * Reports (#47, D125): monthly totals by occasion, counts and cedis only,
 * with a CSV for Finance to copy into Money OS. docs/manual/19-reports-and-guest-data.md
 */
import { staffCedis } from '../../../../shared/utils/staff'

interface Row { month: string, theme: string, bookings: number, guests: number, takingsPesewas: number, refundsPesewas: number, feesPesewas: number, partnersOwedPesewas: number, keptPesewas: number, partnersPaidPesewas: number, taxesPesewas: number, affiliatesOwedPesewas: number, affiliatesPaidPesewas: number }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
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
const { data, error, status } = await useFetch<{ rows: Row[] }>(() => `/api/host/${slug.value}/reports/monthly`, { query, immediate: valid.value, watch: [query] })
const csvUrl = computed(() => `/api/host/${slug.value}/reports/monthly?from=${from.value}&to=${to.value}&format=csv`)
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const rows = computed(() => data.value?.rows ?? [])
const COLS: Array<{ key: keyof Row, label: string, money: boolean }> = [
  { key: 'bookings', label: 'Bookings', money: false },
  { key: 'guests', label: 'Guests', money: false },
  { key: 'takingsPesewas', label: 'Takings', money: true },
  { key: 'refundsPesewas', label: 'Refunds', money: true },
  { key: 'feesPesewas', label: 'Paystack fees (est.)', money: true },
  { key: 'taxesPesewas', label: 'Taxes in it', money: true },
  { key: 'partnersOwedPesewas', label: 'Partners owed (on payouts)', money: true },
  { key: 'affiliatesOwedPesewas', label: 'Affiliates owed', money: true },
  { key: 'keptPesewas', label: 'Kept', money: true },
  { key: 'partnersPaidPesewas', label: 'Partners paid', money: true },
  { key: 'affiliatesPaidPesewas', label: 'Affiliates paid', money: true }
]
const cell = (r: Row, c: typeof COLS[number]) => c.money ? staffCedis(r[c.key] as number) : String(r[c.key])
</script>

<template>
  <UDashboardPanel id="reports">
    <template #header>
      <UDashboardNavbar title="Reports">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <p class="mb-3 text-sm text-muted">
        Monthly totals by occasion: counts and cedis only, never a guest's details. Download the CSV for Money OS.
      </p>
      <div class="mb-4 flex flex-wrap items-end gap-2">
        <UFormField label="From" name="from">
          <UInput v-model="from" type="month" class="w-40" />
        </UFormField>
        <UFormField label="To" name="to">
          <UInput v-model="to" type="month" class="w-40" />
        </UFormField>
        <UButton :to="csvUrl" external label="CSV" icon="i-lucide-sheet" color="neutral" variant="outline" :disabled="!valid" />
      </div>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load the totals" :description="error.statusMessage || error.message" class="mb-4" />
      <USkeleton v-else-if="status === 'pending'" class="h-40 w-full" />
      <div v-else class="overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Monthly totals">
        <table class="w-full text-sm">
          <thead class="bg-elevated/50 text-left text-xs text-muted">
            <tr>
              <th class="px-3 py-2 font-normal">
                Month
              </th>
              <th class="px-3 py-2 font-normal">
                Occasion
              </th>
              <th v-for="c in COLS" :key="c.key" class="px-3 py-2 text-right font-normal whitespace-nowrap">
                {{ c.label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.month + r.theme" class="border-t border-default" :class="r.theme === 'all' ? 'font-medium text-highlighted' : ''">
              <td class="px-3 py-1.5 whitespace-nowrap">
                {{ r.theme === 'all' ? monthLabel(r.month) : '' }}
              </td>
              <td class="px-3 py-1.5 whitespace-nowrap">
                {{ r.theme === 'all' ? 'All occasions' : r.theme }}
              </td>
              <td v-for="c in COLS" :key="c.key" class="px-3 py-1.5 text-right tabular-nums whitespace-nowrap" :class="c.key === 'keptPesewas' && r.keptPesewas < 0 ? 'text-error' : ''">
                {{ cell(r, c) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-3 text-xs text-muted">
        Bookings: made that month and paid something. Takings: payments Paystack confirmed that month. Refunds: paid out that month. Partners owed: stops on a payout whose trip day fell that month; the last days of a month join on the Monday after, so copy a month after that Monday. Taxes in it: each payment's share of its booking's taxes, less refunds' share. Affiliates owed: what affiliates earned on trips that fell that month, on a payout yet or not. Kept: takings less refunds, the fee estimate, taxes, partners owed and affiliates owed. Partners paid: payouts paid that month. Affiliates paid: affiliates' earnings paid that month.
      </p>
    </template>
  </UDashboardPanel>
</template>
