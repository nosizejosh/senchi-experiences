<script setup lang="ts">
/**
 * Your money (#64, D169, D124): what the partner is owed, their payouts from
 * every host, and a statement per host per month as PDF or CSV. Read-only.
 * docs/manual/23-partners.md
 */
import { formatCedis } from '../../../../../../catalogue/shared/utils/money'
import { PAYOUT_STATUS } from '../../../../../shared/utils/payouts'
import { ghanaDate } from '../../../../../shared/utils/receipt'

interface Payout { id: string, code: string, host: string, status: string, amountPesewas: number, whtRateBp: number, withheldPesewas: number, splitPesewas: number, method: string | null, reference: string | null, paidAt: string | null, createdAt: string, stops: number }
interface Statement { hostId: string, host: string, month: string, affiliateId?: string }
/** Affiliate earnings marked paid outside the payout list (#648) */
interface ByHand { paidAt: string | null, reference: string | null, bookings: number, amountPesewas: number, withheldPesewas: number, host: string }
/** Present only when this organisation is also an affiliate (#610, D228) */
interface AffiliateSide { owedPesewas: number, waitingPesewas: number, payouts: Array<Payout & { /** Rewards for tips on it (#1374) */ tips: number }>, paidByHand: ByHand[], statements: Required<Statement>[] }
/** Paid when a guest paid, on no payout yet (#67) */
interface AtCheckout { id: string, bookingCode: string, label: string, onDate: string, leftPesewas: number, state: 'ahead' | 'kept' | 'unearned' }
interface Money { owedPesewas: number, atCheckout: AtCheckout[], payouts: Payout[], statements: Statement[], affiliate: AffiliateSide | null }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const { data, error } = await useFetch<Money>(() => `/api/partner/${slug.value}/money`)
const open = computed(() => (data.value?.payouts ?? []).filter(p => p.status !== 'paid'))
const paid = computed(() => (data.value?.payouts ?? []).filter(p => p.status === 'paid'))
const hosts = computed(() => new Set((data.value?.payouts ?? []).map(p => p.host)).size)
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const file = (s: Statement, format: 'pdf' | 'csv') => `/api/partner/${slug.value}/statement?host=${s.hostId}${s.affiliateId ? `&affiliate=${s.affiliateId}` : ''}&month=${s.month}&format=${format}`
const affOpen = computed(() => (data.value?.affiliate?.payouts ?? []).filter(p => p.status !== 'paid'))
/** What an affiliate payout is for: bookings, rewards for tips, or both */
const counts = (p: { stops: number, tips: number }) => [p.stops || !p.tips ? `${p.stops} ${p.stops === 1 ? 'booking' : 'bookings'}` : '', p.tips ? `${p.tips} ${p.tips === 1 ? 'tip' : 'tips'}` : ''].filter(Boolean).join(', ')
/** Paid payouts and payments by hand in one list, newest first (#648) */
const affPaid = computed(() => [
  ...(data.value?.affiliate?.payouts ?? []).filter(p => p.status === 'paid').map(p => ({ ...p, key: p.id, counts: counts(p), what: p.code, by: ` · by ${how(p)}` })),
  ...(data.value?.affiliate?.paidByHand ?? []).map((p, i) => ({ ...p, key: `hand-${i}`, counts: counts({ stops: p.bookings, tips: 0 }), whtRateBp: null, what: 'Paid by hand, not on a payout', by: '' }))
].sort((x, y) => (y.paidAt ?? '').localeCompare(x.paidAt ?? '')))
const affHosts = computed(() => new Set([...(data.value?.affiliate?.payouts ?? []), ...(data.value?.affiliate?.paidByHand ?? [])].map(p => p.host)).size)
const how = (p: Payout) => p.method === 'paystack' ? 'mobile money (Paystack)' : p.method ? 'mobile money' : 'Paystack when the guests paid'
const hasReference = (p: Payout) => !!p.reference && !!p.method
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
            <span v-for="p in open" :key="p.id" class="text-sm text-muted">{{ p.code }} · {{ p.stops }} {{ p.stops === 1 ? 'stop' : 'stops' }} · {{ PAYOUT_STATUS[p.status]?.label ?? p.status }}<template v-if="p.splitPesewas"> · {{ formatCedis(p.splitPesewas) }} already paid when the guests paid</template><template v-if="hosts > 1"> · {{ p.host }}</template></span>
            <span v-if="!open.length" class="text-sm text-muted">Nothing waiting. Stops go on a payout the Monday after they happen.</span>
          </section>

          <PartnerPayoutAccount :slug="slug" />

          <section v-if="data.atCheckout.length" class="flex flex-col" aria-labelledby="at-checkout">
            <h2 id="at-checkout" class="text-xs font-bold uppercase tracking-wide text-muted pb-1">
              Paid when the guest paid
            </h2>
            <div v-for="s in data.atCheckout" :key="s.id" class="flex justify-between gap-3 py-3 border-t border-default text-sm">
              <span><b>{{ s.label }}</b> · {{ ghanaDate(s.onDate) }}<br><span class="text-muted">{{ s.bookingCode }} · {{ s.state === 'unearned' ? 'the booking didn\'t go ahead, or it was paid twice: this comes off your next payout' : s.state === 'kept' ? 'the guest cancelled late: this is yours' : 'on your payout after the day, already paid' }}</span></span>
              <span class="shrink-0 tabular-nums">{{ formatCedis(s.leftPesewas) }}</span>
            </div>
          </section>

          <section class="flex flex-col" aria-labelledby="paid">
            <h2 id="paid" class="text-xs font-bold uppercase tracking-wide text-muted pb-1">
              Paid
            </h2>
            <p v-if="!paid.length" class="text-sm text-muted py-3 border-t border-default">
              No payouts paid yet.
            </p>
            <div v-for="p in paid" :key="p.id" class="flex justify-between gap-3 py-3 border-t border-default text-sm">
              <span><b>{{ p.paidAt ? ghanaDate(p.paidAt) : '' }}</b> · {{ formatCedis(p.amountPesewas - p.withheldPesewas) }}<template v-if="p.withheldPesewas"><br><span class="text-muted">Due {{ formatCedis(p.amountPesewas) }}, withholding tax {{ percentOf(p.whtRateBp) }} −{{ formatCedis(p.withheldPesewas) }} (for GRA)</span></template><template v-if="p.splitPesewas && p.method"><br><span class="text-muted">{{ formatCedis(p.splitPesewas) }} when the guests paid, {{ formatCedis(p.amountPesewas - p.withheldPesewas - p.splitPesewas) }} after</span></template><br><span class="text-muted">{{ p.code }} · {{ p.stops }} {{ p.stops === 1 ? 'stop' : 'stops' }} · by {{ how(p) }}{{ hasReference(p) ? `, ref ${p.reference}` : '' }}<template v-if="hosts > 1"> · {{ p.host }}</template></span></span>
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
          <!-- A partner that is also an affiliate: what it earns from bookings made through its link, apart from its partner payouts (#610, D228) -->
          <template v-if="data.affiliate">
            <section class="rounded-xl bg-elevated p-4 flex flex-col gap-1" aria-labelledby="aff-owed">
              <h2 id="aff-owed" class="text-sm">
                Owed to you as an affiliate
              </h2>
              <span class="text-3xl font-extrabold">{{ formatCedis(data.affiliate.owedPesewas) }}</span>
              <span v-for="p in affOpen" :key="p.id" class="text-sm text-muted">{{ p.code }} · {{ counts(p) }} · {{ PAYOUT_STATUS[p.status]?.label ?? p.status }}<template v-if="affHosts > 1"> · {{ p.host }}</template></span>
              <span v-if="data.affiliate.waitingPesewas" class="text-sm text-muted">{{ formatCedis(data.affiliate.waitingPesewas) }} more earned, not on a payout yet: it joins one after its month ends, once what you're owed reaches the smallest monthly payout.</span>
              <span v-if="!affOpen.length && !data.affiliate.waitingPesewas" class="text-sm text-muted">Nothing waiting. A booking made through your link earns its share once the trip is done.</span>
            </section>

            <section class="flex flex-col" aria-labelledby="aff-paid">
              <h2 id="aff-paid" class="text-xs font-bold uppercase tracking-wide text-muted pb-1">
                Paid as an affiliate
              </h2>
              <p v-if="!affPaid.length" class="text-sm text-muted py-3 border-t border-default">
                No affiliate payouts paid yet.
              </p>
              <div v-for="p in affPaid" :key="p.key" class="flex justify-between gap-3 py-3 border-t border-default text-sm">
                <span><b>{{ p.paidAt ? ghanaDate(p.paidAt) : '' }}</b> · {{ formatCedis(p.amountPesewas - p.withheldPesewas) }}<template v-if="p.withheldPesewas"><br><span class="text-muted">Due {{ formatCedis(p.amountPesewas) }}, withholding tax {{ p.whtRateBp ? `${percentOf(p.whtRateBp)} ` : '' }}−{{ formatCedis(p.withheldPesewas) }} (for GRA)</span></template><br><span class="text-muted">{{ p.what }} · {{ p.counts }}{{ p.by }}{{ p.reference ? `, ref ${p.reference}` : '' }}<template v-if="affHosts > 1"> · {{ p.host }}</template></span></span>
                <UBadge color="success" variant="subtle" class="shrink-0 self-start" label="Paid" />
              </div>
            </section>

            <section v-if="data.affiliate.statements.length" class="flex flex-col gap-2" aria-labelledby="aff-statements">
              <h2 id="aff-statements" class="text-xs font-bold uppercase tracking-wide text-muted">
                Affiliate statements
              </h2>
              <div v-for="s in data.affiliate.statements" :key="`${s.hostId}-${s.affiliateId}-${s.month}`" class="rounded-xl border border-default bg-elevated flex items-center justify-between px-4 py-2">
                <b>{{ monthName(s.month) }}<template v-if="data.affiliate.statements.some(x => x.hostId !== s.hostId)"> · {{ s.host }}</template></b>
                <span class="flex gap-1">
                  <UButton :to="file(s, 'pdf')" external variant="link" label="PDF" :aria-label="`${monthName(s.month)} affiliate statement as PDF`" />
                  <UButton :to="file(s, 'csv')" external variant="link" label="CSV" :aria-label="`${monthName(s.month)} affiliate statement as CSV`" />
                </span>
              </div>
            </section>
          </template>
          <p class="text-sm text-muted">
            Each stop is paid the Monday after it happens, at the rate in your agreement. A late cancellation pays your share by your terms.
          </p>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
