<script setup lang="ts">
/**
 * Reports (#47, D125): monthly totals by occasion, counts and cedis only,
 * with a CSV for Finance to copy into Money OS, and how often Plan it with your
 * group was tapped (#320). docs/manual/19-reports-and-guest-data.md
 */
import { staffCedis } from '../../../../shared/utils/staff'

interface Row { month: string, theme: string, bookings: number, guests: number, takingsPesewas: number, transfersPesewas: number, giftCardsPesewas: number, refundsPesewas: number, feesPesewas: number, partnersOwedPesewas: number, keptPesewas: number, partnersPaidPesewas: number, taxesPesewas: number, affiliatesOwedPesewas: number, affiliatesPaidPesewas: number, hostOwedPesewas: number, hostPaidPesewas: number, commissionPesewas: number, subscriptionPesewas: number }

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
const { data: taps, error: tapsError, status: tapsStatus } = await useFetch<{ rows: Array<{ month: string, theme: string, taps: number }> }>(() => `/api/host/${slug.value}/reports/group-taps`, { query, immediate: valid.value, watch: [query] })
const tapRows = computed(() => taps.value?.rows ?? [])
const csvUrl = computed(() => `/api/host/${slug.value}/reports/monthly?from=${from.value}&to=${to.value}&format=csv`)
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const rows = computed(() => data.value?.rows ?? [])
const COLS: Array<{ key: keyof Row, label: string, money: boolean }> = [
  { key: 'bookings', label: 'Bookings', money: false },
  { key: 'guests', label: 'Guests', money: false },
  { key: 'takingsPesewas', label: 'Takings', money: true },
  { key: 'transfersPesewas', label: 'Of it, by bank transfer', money: true },
  { key: 'giftCardsPesewas', label: 'Of it, by gift card', money: true },
  { key: 'refundsPesewas', label: 'Refunds', money: true },
  { key: 'feesPesewas', label: 'Paystack fees (est.)', money: true },
  { key: 'taxesPesewas', label: 'Taxes in it', money: true },
  { key: 'partnersOwedPesewas', label: 'Partners owed (on payouts)', money: true },
  { key: 'affiliatesOwedPesewas', label: 'Affiliates owed', money: true },
  { key: 'hostOwedPesewas', label: 'Host owed', money: true },
  { key: 'keptPesewas', label: 'Kept', money: true },
  { key: 'partnersPaidPesewas', label: 'Partners paid', money: true },
  { key: 'affiliatesPaidPesewas', label: 'Affiliates paid', money: true },
  { key: 'hostPaidPesewas', label: 'Host paid', money: true },
  { key: 'commissionPesewas', label: 'Commission', money: true },
  { key: 'subscriptionPesewas', label: 'Subscription', money: true }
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
      <div v-else class="shrink-0 overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Monthly totals">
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
        Bookings: made that month and paid something. Takings: payments Paystack confirmed that month, and companies' bank transfers by the day they reached the account, so record a month's transfers, and any reversal, before you copy it. One Finance pays back by hand after a cancellation counts once it is recorded on the booking. Refunds: paid out that month, by Paystack or by bank. Paystack fees: on takings less bank transfers and gift cards, whose fee was taken when 82Brands sold the card. Partners owed: stops on a payout whose trip day fell that month; the last days of a month join on the Monday after, so copy a month after that Monday. Taxes in it: each payment's or transfer's share of its booking's taxes, less refunds' share. Affiliates owed: what affiliates earned on trips that fell that month, on a payout yet or not. Host owed: what 82Brands owes this host for its own stops on a payout, by trip day. Kept: takings less refunds, the fee estimate, taxes, and what partners, affiliates and the host are owed, plus the subscription. Partners paid: payouts paid that month. Affiliates paid: affiliates' earnings paid that month. Host paid: the host's own stops on payouts paid that month. Commission: 82Brands' share of the host's own stops, already off Host owed. Subscription: what 82Brands charged the host for that month, less anything written off since, on the month's total only.
      </p>
      <h2 class="mt-8 text-sm font-medium text-highlighted">
        Plan it with your group
      </h2>
      <p class="mt-1 mb-3 text-sm text-muted">
        How often booked guests tapped it, by occasion, in these months. Only the number is kept, never whose booking it was.
      </p>
      <p v-if="tapsError" role="alert" class="text-sm text-error">
        Could not load the taps. Check the months, or try again.
      </p>
      <p v-else-if="tapsStatus === 'pending' && !taps" class="text-sm text-muted">
        Loading…
      </p>
      <p v-else-if="!tapRows.length" class="text-sm text-muted">
        No taps in these months.
      </p>
      <div v-else class="w-full max-w-md shrink-0 overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Plan it with your group taps">
        <table class="w-full text-sm">
          <thead class="bg-elevated/50 text-left text-xs text-muted">
            <tr>
              <th class="px-3 py-2 font-normal">
                Month
              </th>
              <th class="px-3 py-2 font-normal">
                Occasion
              </th>
              <th class="px-3 py-2 text-right font-normal">
                Taps
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(r, i) in tapRows" :key="r.month + r.theme" class="border-t border-default">
              <td class="px-3 py-1.5 whitespace-nowrap">
                {{ tapRows[i - 1]?.month === r.month ? '' : monthLabel(r.month) }}
              </td>
              <td class="px-3 py-1.5 whitespace-nowrap">
                {{ r.theme }}
              </td>
              <td class="px-3 py-1.5 text-right tabular-nums">
                {{ r.taps }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </UDashboardPanel>
</template>
