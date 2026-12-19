<script setup lang="ts">
/**
 * Your money (#64, D169, D124): what the partner is owed, their payouts from
 * every host, and a statement per host per month as PDF or CSV. Read-only.
 * docs/manual/23-partners.md
 */
import { formatCedis } from '../../../../../../catalogue/shared/utils/money'
import { PAYOUT_STATUS } from '../../../../../shared/utils/payouts'
import { ghanaDate } from '../../../../../shared/utils/receipt'

interface Payout { id: string, code: string, host: string, status: string, amountPesewas: number, whtRateBp: number, withheldPesewas: number, method: string | null, reference: string | null, paidAt: string | null, createdAt: string, stops: number }
interface Money { owedPesewas: number, payouts: Payout[], statements: { hostId: string, host: string, month: string }[] }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const { data, error } = await useFetch<Money>(() => `/api/partner/${slug.value}/money`)
const open = computed(() => (data.value?.payouts ?? []).filter(p => p.status !== 'paid'))
const paid = computed(() => (data.value?.payouts ?? []).filter(p => p.status === 'paid'))
const hosts = computed(() => new Set((data.value?.payouts ?? []).map(p => p.host)).size)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const file = (s: { hostId: string, month: string }, format: 'pdf' | 'csv') => `/api/partner/${slug.value}/statement?host=${s.hostId}&month=${s.month}&format=${format}`
const how = (p: Payout) => p.method === 'paystack' ? 'mobile money (Paystack)' : 'mobile money'
</script>

<template>
  <UDashboardPanel id="partner-money">
    <template #header>
      <UDashboardNavbar title="Your money">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex flex-col gap-5 max-w-xl">
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load your money" :description="error.statusMessage || error.message" />
        <template v-else-if="data">
          <section class="rounded-xl bg-elevated p-4 flex flex-col gap-1">
            <span class="text-sm">Owed to you now</span>
            <span class="text-3xl font-extrabold">{{ formatCedis(data.owedPesewas) }}</span>
            <span v-for="p in open" :key="p.id" class="text-sm text-muted">{{ p.code }} · {{ p.stops }} {{ p.stops === 1 ? 'stop' : 'stops' }} · {{ PAYOUT_STATUS[p.status]?.label ?? p.status }}<template v-if="hosts > 1"> · {{ p.host }}</template></span>
            <span v-if="!open.length" class="text-sm text-muted">Nothing waiting. Stops go on a payout the Monday after they happen.</span>
          </section>

          <section class="flex flex-col" aria-labelledby="paid">
            <h2 id="paid" class="text-xs font-bold uppercase tracking-wide text-muted pb-1">
              Paid
            </h2>
            <p v-if="!paid.length" class="text-sm text-muted py-3 border-t border-default">
              No payouts paid yet.
            </p>
            <div v-for="p in paid" :key="p.id" class="flex justify-between gap-3 py-3 border-t border-default text-sm">
              <span><b>{{ p.paidAt ? ghanaDate(p.paidAt) : '' }}</b> · {{ formatCedis(p.amountPesewas - p.withheldPesewas) }}<template v-if="p.withheldPesewas"><br><span class="text-muted">Due {{ formatCedis(p.amountPesewas) }}, withholding tax {{ percentOf(p.whtRateBp) }} −{{ formatCedis(p.withheldPesewas) }} (for GRA)</span></template><br><span class="text-muted">{{ p.code }} · {{ p.stops }} {{ p.stops === 1 ? 'stop' : 'stops' }} · by {{ how(p) }}{{ p.reference ? `, ref ${p.reference}` : '' }}<template v-if="hosts > 1"> · {{ p.host }}</template></span></span>
              <UBadge color="success" variant="subtle" class="shrink-0 self-start" label="Paid" />
            </div>
          </section>

          <section class="flex flex-col gap-2" aria-labelledby="statements">
            <h2 id="statements" class="text-xs font-bold uppercase tracking-wide text-muted">
              Monthly statements
            </h2>
            <p v-if="!data.statements.length" class="text-sm text-muted">
              Your first statement shows here once a stop is on a payout.
            </p>
            <div v-for="s in data.statements" :key="`${s.hostId}-${s.month}`" class="rounded-xl border border-default bg-elevated flex items-center justify-between px-4 py-2">
              <b>{{ monthName(s.month) }}<template v-if="hosts > 1 || data.statements.some(x => x.hostId !== s.hostId)"> · {{ s.host }}</template></b>
              <span class="flex gap-1">
                <UButton :to="file(s, 'pdf')" external variant="link" label="PDF" :aria-label="`${monthName(s.month)} statement as PDF`" />
                <UButton :to="file(s, 'csv')" external variant="link" label="CSV" :aria-label="`${monthName(s.month)} statement as CSV`" />
              </span>
            </div>
          </section>
          <p class="text-sm text-muted">
            Each stop is paid the Monday after it happens, at the rate in your agreement. A late cancellation pays your share by your terms.
          </p>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
