<script setup lang="ts">
/**
 * A host's payouts (#46, D124), on its Payouts page and in System → Hosts'
 * payouts: what each partner is owed, built every Monday from
 * delivered stops and late cancellations; mark one paid with the mobile-money
 * reference, or pay now by Paystack transfer with Paystack's code (D25) when
 * transfers are on; a monthly statement per partner as CSV or PDF. A host's own
 * stays and experiences are on it too, paid by 82Brands (#730, D328). With
 * `scouts`, System → Scouts' pay: the platform's own list (#1107, D503).
 * docs/manual/18-payouts.md
 */
import { staffCedis, fetchProblem } from '../../shared/utils/staff'
import { PAYOUT_STATUS } from '../../shared/utils/payouts'
import { hostChargeWords, type HostChargeRules } from '../../shared/utils/hostPayRules'

interface Payout { id: string, code: string, weekOf: string, status: string, amountPesewas: number, whtRateBp: number, withheldPesewas: number, splitPesewas: number, /** A host's subscription (#731) */ chargePesewas: number, blocked: boolean, method: string | null, reference: string | null, failure: string | null, paidAt: string | null, partnerId: string | null, affiliateId: string | null, payeeKind: 'partner' | 'affiliate' | 'host' | 'scout', partner: string, canTransfer: boolean, stops: number, oldestOn: string | null }
interface Item { kind: string, bookingCode: string, label: string, onDate: string, units: number, unitNetPesewas: number, keepsPercent: number, amountPesewas: number, rateFromToday: boolean, grossPesewas?: number | null, taxesPesewas?: number | null, chargePercent?: number | null, chargePesewas?: number | null }
/** Nights at different rates (#209): the rate shown is their average, the amount is exact */
const averaged = (i: Item) => Math.round(i.units * i.unitNetPesewas * i.keepsPercent / 100) !== i.amountPesewas
/** A partner's share sent when a guest paid, on no payout yet (#67, D290) */
interface Share { id: string, partner: string, bookingCode: string, label: string, onDate: string, amountPesewas: number, leftPesewas: number, reference: string, state: 'unclear' | 'ahead' | 'kept' | 'unearned', note: string | null }
interface ChargeMonth { month: string, amountPesewas: number, writtenOffPesewas: number, leftPesewas: number, writeOffReason?: string | null }
/** The host's own stops (#730): whether the list pays them, where to, and the ones whose money isn't settled */
interface Own { id: string, on: boolean, account: { set: boolean, hint: string | null, usableFrom: string | null }, /** What 82Brands charges it, and months no payout has covered yet (#731) */ charge: HostChargeRules, chargeChanged: boolean, owingPesewas: number, /** Months still to come off, or written off (#806) */ months?: ChargeMonth[], waiting: { bookingCode: string, label: string, onDate: string, why: 'not_paid_up' | 'refund_open' | 'on_credit' | 'not_done' }[] }
interface List { own: Own, payouts: Payout[], noRate: { bookingCode: string, label: string, onDate: string }[], partners: { id: string, name: string, canTransfer: boolean, hint: string | null, canSplit: boolean, usableFrom: string | null }[], shares: Share[], splitOn: boolean, affiliates?: { id: string, name: string, canTransfer: boolean }[], /** Scouts, only to a sys-admin (#1107) */ scouts?: { id: string, name: string }[], transfersOn: boolean, canMarkPaid: boolean, canTransfer: boolean, /** System → Payments (#659); the server always sends it */ transferCapPesewas: number }

/** `own`: only what 82Brands owes the host for its own stops, for System → Hosts' payouts, where a sys-admin pays a host whose pages it doesn't have (#730) */
const props = defineProps<{ slug: string, own?: boolean, /** Only scouts' pay */ scouts?: boolean }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const { data, error, refresh: reload, status: loading } = await useFetch<List>(() => `/api/host/${props.slug}/payouts`)
async function refresh() {
  await reload()
  emit('changed')
}
const payouts = computed(() => (data.value?.payouts ?? []).filter(p => (!props.own || p.payeeKind === 'host') && (!props.scouts || p.payeeKind === 'scout')))

const open = computed(() => payouts.value.filter(p => p.status !== 'paid'))
const paid = computed(() => payouts.value.filter(p => p.status === 'paid'))
/** What's left to send: what's due less withholding tax (#549, D216), less what they had when the guests paid (#67) and a host's subscription (#731) */
const toPay = (p: Payout) => p.amountPesewas - p.withheldPesewas - p.splitPesewas - p.chargePesewas
const owedTotal = computed(() => open.value.reduce((n, p) => n + toPay(p), 0))
const badge = (s: string) => PAYOUT_STATUS[s] ?? { label: s, color: 'neutral' as const }
// The aim is to pay within 7 days of the service (PRD): how long the oldest stop on a payout has waited
const today = new Date().toISOString().slice(0, 10)
const waited = (p: Payout) => p.oldestOn ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${p.oldestOn}T00:00:00Z`)) / 86_400_000) : 0
/** Only 82Brands marks an affiliate's or a scout's payout, or a host's own, paid */
const mayMark = (p: Payout) => p.payeeKind === 'partner' ? !!data.value?.canMarkPaid : !!data.value?.canTransfer
const WAITS = { not_paid_up: 'the guest hasn\'t paid all of it yet', refund_open: 'a refund hasn\'t reached the guest yet', on_credit: 'the company hasn\'t paid the cancellation charge', not_done: 'it isn\'t marked done on Today' }
// Affiliates are paid monthly for the month before (D228): the 7 days are for partners and the host itself. One with nothing to send waits for its next stops (#731)
const isLate = (p: Payout) => p.payeeKind !== 'affiliate' && p.payeeKind !== 'scout' && waited(p) > 7 && toPay(p) > 0
/** What a payout is made of, for its payee */
const PARTS = { partner: ['stop', 'stops'], host: ['stop', 'stops'], affiliate: ['booking', 'bookings'], scout: ['line', 'lines'] } as const
const partsOf = (p: Payout, n = 2) => PARTS[p.payeeKind][n === 1 ? 0 : 1]
const late = computed(() => open.value.filter(p => isLate(p)).length)
const toSend = computed(() => open.value.filter(p => toPay(p) > 0).length)
const busy = ref('')

async function act(id: string, label: string, run: () => Promise<{ status?: string, failure?: string | null } | unknown>) {
  busy.value = id
  try {
    const r = await run() as { status?: string, failure?: string | null } | undefined
    toast.add({ title: label, description: r?.failure ?? (r?.status ? `Now: ${badge(r.status).label}` : undefined), color: r?.status === 'failed' ? 'error' : 'success' })
    await refresh()
    return true
  }
  catch (e) {
    toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' })
    await refresh()
    return false
  }
  finally {
    busy.value = ''
  }
}

const building = ref(false)
async function build() {
  building.value = true
  try {
    const r = await $fetch<{ weekOf: string, stops: number, payouts: string[], noRate: number, hostStopsTakenOff: number, scoutLines: number }>(`/api/host/${props.slug}/payouts/build`, { method: 'POST' })
    toast.add({ title: props.scouts ? r.scoutLines ? `${r.scoutLines} ${r.scoutLines === 1 ? 'line' : 'lines'} added to ${r.payouts.length} ${r.payouts.length === 1 ? 'payout' : 'payouts'}` : 'Nothing new was earned' : r.stops ? `${r.stops} stops added to ${r.payouts.length} payouts` : 'Nothing new is owed', description: `The list for the week of ${r.weekOf}${r.noRate ? `; ${r.noRate} stops have no rate` : ''}${r.hostStopsTakenOff ? `; ${r.hostStopsTakenOff} of the host's own changed or came off` : ''}.` })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Could not build the list', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    building.value = false
  }
}

// One payout's stops, opened on request
const shown = ref<string | null>(null)
const items = ref<Item[]>([])
/** The months of subscription the payout shown took (#731) */
const charges = ref<{ month: string, amountPesewas: number }[]>([])
const monthWord = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
async function toggle(p: Payout) {
  if (shown.value === p.id) {
    shown.value = null
    return
  }
  items.value = []
  charges.value = []
  shown.value = p.id
  try {
    const r = await $fetch<{ items: Item[], charges: { month: string, amountPesewas: number }[] }>(`/api/host/${props.slug}/payouts/${p.id}`)
    items.value = r.items
    charges.value = r.charges
  }
  catch (e) {
    toast.add({ title: 'Could not load the stops', description: fetchProblem(e).message, color: 'error' })
  }
}

// Mark paid by hand
const marking = ref<Payout | null>(null)
const reference = ref('')
const referenceOk = computed(() => /^[A-Za-z0-9._-]{4,40}$/.test(reference.value.trim()))
function startMark(p: Payout) {
  reference.value = ''
  marking.value = p
}
async function confirmMark() {
  const p = marking.value!
  const ok = await act(p.id, `${p.code} marked paid`, () => $fetch(`/api/host/${props.slug}/payouts/${p.id}/paid`, { method: 'POST', body: { reference: reference.value.trim(), expectPesewas: toPay(p) } }))
  if (ok) marking.value = null
}

// Pay now by Paystack transfer, then Paystack's code
const sending = ref<Payout | null>(null)
async function confirmSend() {
  const p = sending.value!
  sending.value = null
  await act(p.id, `${p.code} sent to Paystack`, () => $fetch(`/api/host/${props.slug}/payouts/${p.id}/send`, { method: 'POST', body: { expectPesewas: toPay(p) } }))
}
const otp = reactive<Record<string, string>>({})
const approve = (p: Payout) => act(p.id, 'Code accepted', () => $fetch(`/api/host/${props.slug}/payouts/${p.id}/otp`, { method: 'POST', body: { otp: (otp[p.id] ?? '').trim() } }))
const resend = (p: Payout) => act(p.id, 'Paystack is sending a new code', () => $fetch(`/api/host/${props.slug}/payouts/${p.id}/otp`, { method: 'POST', body: { resend: true } }))
const check = (p: Payout) => act(p.id, 'Checked with Paystack', () => $fetch(`/api/host/${props.slug}/payouts/${p.id}/check`, { method: 'POST' }))
const canSend = (p: Payout) => !!data.value?.canTransfer && !!data.value.transfersOn && p.canTransfer && !p.blocked && ['owed', 'failed'].includes(p.status) && toPay(p) > 0 && toPay(p) <= data.value.transferCapPesewas

// Shares paid at checkout (#67, D290): a sys-admin says what Paystack shows for an unclear or returned one
const SHARE: Record<Share['state'], { label: string, color: 'warning' | 'info' | 'neutral' }> = {
  unclear: { label: 'Check in Paystack', color: 'warning' },
  unearned: { label: 'Comes off their next payout', color: 'warning' },
  ahead: { label: 'Paid ahead of the day', color: 'neutral' },
  kept: { label: 'Theirs: the guest cancelled late', color: 'neutral' }
}
type Outcome = 'made' | 'not_made' | 'returned'
const deciding = ref<{ share: Share, outcome: Outcome } | null>(null)
const decideNote = ref('')
/** For a share that reached them: how much did, in cedis (the share unless Paystack shows less) */
const decideAmount = ref(0)
const decideOk = computed(() => decideNote.value.trim().length >= 3 && (deciding.value?.outcome !== 'made' || (decideAmount.value > 0 && Math.round(decideAmount.value * 100) <= deciding.value.share.amountPesewas)))
const DECIDE: Record<Outcome, { title: string, button: string, words: string }> = {
  made: { title: 'The share reached them', button: 'It reached them', words: 'It counts as paid, and the payout asks only for the rest.' },
  not_made: { title: 'The share never left', button: 'It never left', words: 'The payout asks for all of it again.' },
  returned: { title: 'The share came back', button: 'It came back', words: 'It stops counting as paid, so nothing comes off their next payout.' }
}
function startDecide(share: Share, outcome: Outcome) {
  decideNote.value = ''
  decideAmount.value = share.amountPesewas / 100
  deciding.value = { share, outcome }
}
async function confirmDecide() {
  const d = deciding.value!
  const ok = await act(d.share.id, DECIDE[d.outcome].title, () => $fetch(`/api/host/${props.slug}/payouts/shares/${d.share.id}`, { method: 'POST', body: { outcome: d.outcome, ...(d.outcome === 'made' ? { amountPesewas: Math.round(decideAmount.value * 100) } : {}), note: decideNote.value.trim(), confirm: true } }))
  if (ok) deciding.value = null
}

// A month of subscription charged by mistake (#806, D371): 82Brands writes off what no payout has taken
const writing = ref<ChargeMonth | null>(null)
const writeWhy = ref('')
const writeSure = ref(false)
function startWriteOff(m: ChargeMonth) {
  writeWhy.value = ''
  writeSure.value = false
  writing.value = m
}
async function confirmWriteOff() {
  const m = writing.value!
  const ok = await act(`month:${m.month}`, `${monthWord(m.month)} written off`, () => $fetch(`/api/admin/host-payouts/${props.slug}/write-off`, { method: 'POST', body: { month: m.month, expectPesewas: m.leftPesewas, reason: writeWhy.value.trim(), confirm: true } }))
  if (ok) writing.value = null
}

// Statements
const lastMonth = () => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - 1)
  return d.toISOString().slice(0, 7)
}
// A statement for a partner or an affiliate (#533, D228): the choice is `partner:<id>` or `affiliate:<id>`
const stPartner = ref<string | undefined>(undefined)
const stMonth = ref(lastMonth())
const partnerItems = computed(() => [
  ...(data.value?.own.on ? [{ label: 'This host, for its own stops', value: data.value.own.id }] : []),
  ...(props.own ? [] : data.value?.partners ?? []).map(p => ({ label: p.name, value: p.id }))
])
const hasOwn = computed(() => !!data.value && (data.value.own.on || data.value.payouts.some(p => p.payeeKind === 'host')))
const payeeItems = computed(() => [
  ...(hasOwn.value ? [{ label: 'This host, for its own stops', value: `partner:${data.value!.own.id}` }] : []),
  ...(props.own ? [] : data.value?.partners ?? []).map(p => ({ label: p.name, value: `partner:${p.id}` })),
  ...(props.own ? [] : data.value?.affiliates ?? []).map(a => ({ label: `${a.name} (affiliate)`, value: `affiliate:${a.id}` })),
  ...(props.own ? [] : data.value?.scouts ?? []).map(a => ({ label: props.scouts ? a.name : `${a.name} (scout)`, value: `affiliate:${a.id}` }))
])
watch(payeeItems, (ps) => {
  if (!stPartner.value && ps.length) stPartner.value = ps[0]!.value
}, { immediate: true })
const statementUrl = (format: 'csv' | 'pdf') => {
  const [kind, id] = (stPartner.value ?? ':').split(':')
  return `/api/host/${props.slug}/payouts/statement?${kind === 'affiliate' ? 'affiliate' : 'partner'}=${id}&month=${stMonth.value}&format=${format}`
}

// Register a partner's mobile money for pay now
const reg = reactive({ open: false, partnerId: undefined as string | undefined, name: '', phone: '', network: 'MTN' as 'MTN' | 'Telecel' | 'AT' })
async function register() {
  const ok = await act('register', 'Mobile money registered with Paystack', () => $fetch(`/api/host/${props.slug}/payouts/recipients`, { method: 'POST', body: { partnerId: reg.partnerId, name: reg.name.trim(), phone: reg.phone.trim(), network: reg.network } }))
  if (ok) Object.assign(reg, { open: false, name: '', phone: '' })
}
</script>

<template>
  <div>
  <UAlert v-if="error" color="error" variant="subtle" title="Could not load payouts" :description="error.statusMessage || error.message" class="mb-4" />
  <template v-else-if="data">
    <!-- Where 82Brands pays this host, for its own owners and admins (#730) -->
    <PartnerPayoutAccount v-if="data.own.on && !data.canTransfer" :slug="slug" host class="mb-4 max-w-xl" @saved="refresh" />
    <!-- What 82Brands charges it, in its own words (#731, D329) -->
    <p v-if="data.own.on" class="mb-4 text-sm text-muted" data-own-charge>
      {{ own ? hostChargeWords(data.own.charge).replace("your own", "its own") : hostChargeWords(data.own.charge) }}<template v-if="data.own.chargeChanged"> Each booking keeps the commission it was made under; a subscription starts, changes or stops with the next month.</template><template v-if="data.own.owingPesewas">{{ ` ${staffCedis(data.own.owingPesewas)} of subscription is still to come off the next payouts.` }}</template>
    </p>
    <ul v-if="data.own.months?.length" class="mb-4 max-w-3xl divide-y divide-default rounded-lg border border-default text-sm" aria-label="Months of subscription" data-own-months>
      <li v-for="m in data.own.months" :key="m.month" class="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <span class="min-w-0">
          <span class="font-medium text-highlighted">Subscription, {{ monthWord(m.month) }}</span>: {{ staffCedis(m.amountPesewas) }}<span class="block text-xs text-muted">{{ [m.leftPesewas ? `${staffCedis(m.leftPesewas)} not paid yet` : '', m.writtenOffPesewas ? `${staffCedis(m.writtenOffPesewas)} written off${m.writeOffReason ? `: ${m.writeOffReason}` : ''}` : ''].filter(Boolean).join(' · ') }}</span>
        </span>
        <UButton v-if="own && data.canTransfer && m.leftPesewas" size="sm" color="error" variant="outline" label="Write off" :aria-label="`Write off ${monthWord(m.month)}`" :disabled="busy === `month:${m.month}`" @click="startWriteOff(m)" />
      </li>
    </ul>
    <div v-if="data.canMarkPaid" class="mb-4">
      <UButton label="Build the list now" icon="i-lucide-list-restart" color="neutral" variant="outline" :loading="building" @click="build" />
    </div>
    <div class="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1">
      <p class="text-2xl font-semibold tabular-nums text-highlighted">
        {{ staffCedis(owedTotal) }}
      </p>
      <p class="text-sm text-muted">
        owed on {{ toSend }} {{ toSend === 1 ? 'payout' : 'payouts' }}.<template v-if="!scouts"> The aim is to pay within 7 days of the service<template v-if="!own">; affiliates are paid once a month for the month before</template>.</template> The list builds itself every Monday morning.
      </p>
      <p v-if="late" class="text-sm font-medium text-error">
        {{ late }} {{ late === 1 ? 'payout has' : 'payouts have' }} a stop waiting more than 7 days.
      </p>
    </div>

    <div v-if="!data.transfersOn" class="mb-4 flex gap-3 rounded-lg border border-default bg-elevated/50 p-3 text-sm">
      <UIcon name="i-lucide-hand-coins" class="mt-0.5 size-5 shrink-0 text-muted" />
      <p><span class="font-medium text-highlighted">Pay by mobile money, then mark it paid.</span> Pay now by Paystack transfer is switched off.</p>
    </div>
    <div v-if="!own && data.noRate.length" class="mb-4 flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
      <UIcon name="i-lucide-circle-alert" class="mt-0.5 size-5 shrink-0 text-warning" />
      <div>
        <p class="font-medium text-highlighted">
          {{ data.noRate.length === 1 ? '1 stop is owed but has no rate' : `${data.noRate.length} stops are owed but have no rate` }}
        </p>
        <p class="text-muted">
          Set the product's net rate in the catalogue; they join the next list.
        </p>
        <ul class="mt-1">
          <li v-for="n in data.noRate.slice(0, 5)" :key="n.bookingCode + n.label">
            <NuxtLink :to="`/admin/${slug}/bookings/${n.bookingCode}`" class="hover:underline">{{ n.bookingCode }}</NuxtLink> · {{ n.label }} · {{ n.onDate }}
          </li>
          <li v-if="data.noRate.length > 5" class="text-muted">
            and {{ data.noRate.length - 5 }} more
          </li>
        </ul>
      </div>
    </div>

    <div v-if="data.own.waiting.length" class="mb-4 flex gap-3 rounded-lg border border-default bg-elevated/50 p-3 text-sm" data-own-waiting>
      <UIcon name="i-lucide-hourglass" class="mt-0.5 size-5 shrink-0 text-muted" />
      <div>
        <p class="font-medium text-highlighted">
          {{ data.own.waiting.length === 1 ? '1 of the host\'s own stops waits' : `${data.own.waiting.length} of the host's own stops wait` }}
        </p>
        <ul class="mt-1">
          <li v-for="w in data.own.waiting.slice(0, 5)" :key="w.bookingCode + w.label">
            <NuxtLink :to="`/admin/${slug}/bookings/${w.bookingCode}`" class="hover:underline">{{ w.bookingCode }}</NuxtLink> · {{ w.label }} · {{ w.onDate }}: {{ WAITS[w.why] }}
          </li>
          <li v-if="data.own.waiting.length > 5" class="text-muted">
            and {{ data.own.waiting.length - 5 }} more
          </li>
        </ul>
      </div>
    </div>

    <h2 class="mb-2 text-sm font-semibold text-highlighted">
      To pay
    </h2>
    <p v-if="!open.length" class="mb-6 rounded-lg border border-default p-4 text-sm text-muted">
      Nothing is owed right now.
    </p>
    <ul v-else class="mb-6 divide-y divide-default rounded-lg border border-default">
      <li v-for="p in open" :key="p.id" class="p-3 sm:p-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">
              {{ p.partner }}<UBadge v-if="p.payeeKind === 'affiliate'" color="neutral" variant="subtle" size="sm" class="ml-1">Affiliate</UBadge><UBadge v-if="p.payeeKind === 'scout' && !scouts" color="neutral" variant="subtle" size="sm" class="ml-1">Scout</UBadge><UBadge v-if="p.payeeKind === 'host'" color="info" variant="subtle" size="sm" class="ml-1">Own stops, paid by 82Brands</UBadge>
            </p>
            <p class="text-xs text-muted">
              {{ p.code }} · {{ p.stops }} {{ partsOf(p, p.stops) }}<template v-if="p.oldestOn">
                · <span :class="isLate(p) ? 'font-medium text-error' : ''">oldest from {{ p.oldestOn }}, {{ waited(p) }} {{ waited(p) === 1 ? 'day' : 'days' }} ago</span>
              </template>
            </p>
          </div>
          <div class="flex items-center gap-3">
            <UBadge :color="badge(p.status).color" variant="subtle">
              {{ badge(p.status).label }}
            </UBadge>
            <span class="text-lg font-semibold tabular-nums">{{ staffCedis(toPay(p)) }}</span>
          </div>
        </div>
        <!-- What's due, what's withheld for GRA and what the partner gets (#549, D216) -->
        <p v-if="p.withheldPesewas" class="mt-1 text-right text-xs text-muted tabular-nums">Due {{ staffCedis(p.amountPesewas) }} · withholding tax {{ percentOf(p.whtRateBp) }} −{{ staffCedis(p.withheldPesewas) }} · {{ p.splitPesewas || p.chargePesewas ? 'after tax' : 'to pay' }} {{ staffCedis(p.amountPesewas - p.withheldPesewas) }}</p>
        <p v-if="p.splitPesewas" class="mt-1 text-right text-xs text-muted tabular-nums">{{ staffCedis(p.splitPesewas) }} went to them when the guests paid · left to pay {{ staffCedis(toPay(p)) }}</p>
        <p v-if="p.chargePesewas" class="mt-1 text-right text-xs text-muted tabular-nums">Subscription to 82Brands −{{ staffCedis(p.chargePesewas) }} · {{ toPay(p) > 0 ? `to pay ${staffCedis(toPay(p))}` : 'nothing to send yet: it waits for the next stops' }}</p>
        <p v-if="p.blocked" class="mt-2 text-sm text-warning">
          A share may have gone to them when a guest paid. Check it under Paid at checkout before you pay this.
        </p>
        <p v-if="p.failure" class="mt-2 text-sm text-error">
          {{ p.failure }}
        </p>
        <div v-if="p.status === 'awaiting_otp' && data.canTransfer" class="mt-3 flex flex-wrap items-end gap-2">
          <UFormField label="Code Paystack texted the business owner" :name="`otp-${p.id}`">
            <UInput v-model="otp[p.id]" inputmode="numeric" autocomplete="one-time-code" maxlength="8" class="w-40" />
          </UFormField>
          <UButton label="Approve the transfer" :disabled="!/^\d{4,8}$/.test((otp[p.id] ?? '').trim())" :loading="busy === p.id" @click="approve(p)" />
          <UButton label="Send a new code" color="neutral" variant="ghost" :disabled="busy === p.id" @click="resend(p)" />
        </div>
        <div class="mt-3 flex flex-wrap gap-2">
          <UButton :label="`${shown === p.id ? 'Hide' : 'See'} the ${partsOf(p)}`" size="sm" color="neutral" variant="ghost" :icon="shown === p.id ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" @click="toggle(p)" />
          <UButton v-if="mayMark(p) && ['owed', 'failed'].includes(p.status) && toPay(p) > 0 && !p.blocked" label="Mark paid" size="sm" color="neutral" variant="outline" icon="i-lucide-check" :disabled="busy === p.id" @click="startMark(p)" />
          <UButton v-if="canSend(p)" label="Pay now" size="sm" icon="i-lucide-send" :disabled="busy === p.id" @click="sending = p" />
          <UButton v-if="p.method === 'paystack' && ['sending', 'awaiting_otp', 'failed'].includes(p.status) && data.canMarkPaid" label="Check with Paystack" size="sm" color="neutral" variant="ghost" icon="i-lucide-refresh-cw" :loading="busy === p.id" @click="check(p)" />
          <span v-if="data.canTransfer && data.transfersOn && !p.canTransfer && ['owed', 'failed'].includes(p.status)" class="self-center text-xs text-muted">{{ p.payeeKind === 'affiliate' ? 'Add their Paystack recipient in System → Gift cards and codes → Affiliates to pay now.' : p.payeeKind === 'scout' ? 'Add their Paystack recipient above to pay now.' : 'Register their mobile money below to pay now.' }}</span>
        </div>
        <div v-if="shown === p.id" class="mt-3 overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr><th class="py-1 pr-3 font-normal">Day</th><th class="py-1 pr-3 font-normal">Booking</th><th class="py-1 pr-3 font-normal">{{ p.payeeKind === 'scout' ? 'What earned it' : p.payeeKind === 'affiliate' ? 'What' : 'Stop' }}</th><th v-if="p.payeeKind !== 'scout'" class="py-1 pr-3 text-right font-normal">Units × rate</th><th class="py-1 text-right font-normal">Owed</th></tr>
            </thead>
            <tbody>
              <tr v-for="(i, at) in items" :key="`${at}${i.bookingCode}`" class="border-t border-default">
                <td class="py-1 pr-3 whitespace-nowrap">{{ i.onDate }}</td>
                <td class="py-1 pr-3"><template v-if="p.payeeKind === 'scout'">{{ i.bookingCode || '–' }}</template><NuxtLink v-else :to="`/admin/${slug}/bookings/${i.bookingCode}`" class="hover:underline">{{ i.bookingCode }}</NuxtLink></td>
                <td class="py-1 pr-3">{{ i.label }}<span v-if="i.kind === 'late_cancel'" class="text-muted"> · cancelled late, keeps {{ i.keepsPercent }}%</span><span v-if="i.rateFromToday" class="text-warning"> · today's rate</span><span v-if="i.taxesPesewas" class="block text-xs text-muted">Price {{ staffCedis(i.grossPesewas ?? 0) }} less taxes {{ staffCedis(i.taxesPesewas) }}</span><span v-if="i.chargePesewas" class="block text-xs text-muted">Less 82Brands' {{ i.chargePercent }}% commission {{ staffCedis(i.chargePesewas) }}</span></td>
                <td v-if="p.payeeKind !== 'scout'" class="py-1 pr-3 text-right tabular-nums whitespace-nowrap">{{ i.units }} × {{ averaged(i) ? 'about ' : '' }}{{ staffCedis(i.unitNetPesewas) }}</td>
                <td class="py-1 text-right tabular-nums whitespace-nowrap">{{ staffCedis(i.amountPesewas) }}</td>
              </tr>
            </tbody>
          </table>
          <p v-for="c in charges" :key="c.month" class="border-t border-default py-1 text-xs text-muted tabular-nums">Subscription for {{ monthWord(c.month) }}: −{{ staffCedis(c.amountPesewas) }}</p>
        </div>
      </li>
    </ul>

    <template v-if="!own && data.shares.length">
      <h2 class="mb-1 text-sm font-semibold text-highlighted">
        Paid at checkout
      </h2>
      <p class="mb-2 text-sm text-muted">
        Paystack sent these to the partner when the guest paid. Each comes off the payout for its own stop once the day has passed.
      </p>
      <ul class="mb-6 divide-y divide-default rounded-lg border border-default" aria-label="Paid at checkout">
        <li v-for="s in data.shares" :key="s.id" class="p-3 sm:p-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="font-medium text-highlighted">{{ s.partner }}</p>
              <p class="text-xs text-muted"><NuxtLink :to="`/admin/${slug}/bookings/${s.bookingCode}`" class="hover:underline">{{ s.bookingCode }}</NuxtLink> · {{ s.label }} · {{ s.onDate }} · payment {{ s.reference }}</p>
              <p v-if="s.state === 'unclear' && s.note" class="mt-1 text-sm text-muted">{{ s.note }}</p>
            </div>
            <div class="flex items-center gap-3">
              <UBadge :color="SHARE[s.state].color" variant="subtle">{{ SHARE[s.state].label }}</UBadge>
              <span class="text-lg font-semibold tabular-nums">{{ staffCedis(s.leftPesewas) }}</span>
            </div>
          </div>
          <div v-if="data.canTransfer && (s.state === 'unclear' || s.state === 'unearned')" class="mt-3 flex flex-wrap gap-2">
            <template v-if="s.state === 'unclear'">
              <UButton label="It reached them" size="sm" color="neutral" variant="outline" @click="startDecide(s, 'made')" />
              <UButton label="It never left" size="sm" color="neutral" variant="outline" @click="startDecide(s, 'not_made')" />
            </template>
            <UButton v-else label="It came back" size="sm" color="neutral" variant="outline" @click="startDecide(s, 'returned')" />
          </div>
        </li>
      </ul>
    </template>

    <div class="mb-6 grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <h2 class="text-sm font-semibold text-highlighted">
            Monthly statement
          </h2>
        </template>
        <p class="mb-3 text-sm text-muted">
          <template v-if="scouts">Each line of that month with what earned it, and when it was paid. No guest details: ready to send.</template><template v-else>Each stop on a payout that month (for an affiliate, each booking that earned them a share and each tip's reward), what it owed and when it was paid. Booking codes only, no guest details: ready to send.</template>
        </p>
        <div v-if="payeeItems.length" class="flex flex-wrap items-end gap-2">
          <UFormField :label="scouts ? 'Scout' : 'Partner or affiliate'" name="st-partner">
            <USelect v-model="stPartner" :items="payeeItems" class="w-56" />
          </UFormField>
          <UFormField label="Month" name="st-month">
            <UInput v-model="stMonth" type="month" class="w-40" />
          </UFormField>
          <UButton :to="statementUrl('pdf')" external label="PDF" icon="i-lucide-file-text" color="neutral" variant="outline" :disabled="!stPartner || !/^\d{4}-\d{2}$/.test(stMonth)" />
          <UButton :to="statementUrl('csv')" external label="CSV" icon="i-lucide-sheet" color="neutral" variant="outline" :disabled="!stPartner || !/^\d{4}-\d{2}$/.test(stMonth)" />
        </div>
        <p v-else class="text-sm text-muted">
          {{ scouts ? 'No scout has earned anything yet.' : 'No partners yet.' }}
        </p>
      </UCard>

      <UCard v-if="data.canTransfer && data.transfersOn && !scouts">
        <template #header>
          <h2 class="text-sm font-semibold text-highlighted">
            Mobile money for pay now
          </h2>
        </template>
        <p class="mb-3 text-sm text-muted">
          Partners set this themselves under Your money, and a host on this page. The number goes to Paystack, which keeps it; we keep Paystack's codes and the last three digits.<template v-if="data.splitOn"> Shares go to them at checkout when they qualify.</template>
        </p>
        <ul class="mb-3 text-sm">
          <li v-if="data.own.on" class="flex justify-between gap-2 py-0.5">
            <span>This host, for its own stops</span><span class="text-right" :class="data.own.account.set ? 'text-success' : 'text-muted'">{{ data.own.account.hint ?? 'Not yet' }}<span v-if="data.own.account.usableFrom" class="block text-xs text-warning">Changed: can be paid from {{ data.own.account.usableFrom.slice(0, 16).replace('T', ' ') }}</span></span>
          </li>
          <li v-for="pt in (own ? [] : data.partners)" :key="pt.id" class="flex justify-between gap-2 py-0.5">
            <span>{{ pt.name }}</span><span class="text-right" :class="pt.canTransfer ? 'text-success' : 'text-muted'">{{ pt.canTransfer ? pt.hint ?? 'Registered' : 'Not yet' }}<span v-if="pt.usableFrom" class="block text-xs text-warning">Changed: can be paid from {{ pt.usableFrom.slice(0, 16).replace('T', ' ') }}</span><span v-else-if="data.splitOn && pt.canTransfer && !pt.canSplit" class="block text-xs text-muted">Paid from the list only: set it again to pay at checkout</span></span>
          </li>
        </ul>
        <UButton v-if="!reg.open" label="Register an account" size="sm" color="neutral" variant="outline" @click="reg.open = true" />
        <div v-else class="grid gap-2 sm:grid-cols-2">
          <UFormField label="Partner or host" name="reg-partner">
            <USelect v-model="reg.partnerId" :items="partnerItems" class="w-full" />
          </UFormField>
          <UFormField label="Network" name="reg-network">
            <USelect v-model="reg.network" :items="['MTN', 'Telecel', 'AT']" class="w-full" />
          </UFormField>
          <UFormField label="Name on the account" name="reg-name">
            <UInput v-model="reg.name" autocomplete="off" class="w-full" />
          </UFormField>
          <UFormField label="Mobile-money number" name="reg-phone">
            <UInput v-model="reg.phone" inputmode="tel" autocomplete="off" class="w-full" />
          </UFormField>
          <div class="flex gap-2 sm:col-span-2">
            <UButton label="Register with Paystack" :disabled="!reg.partnerId || reg.name.trim().length < 2 || reg.phone.trim().length < 9" :loading="busy === 'register'" @click="register" />
            <UButton label="Cancel" color="neutral" variant="ghost" @click="reg.open = false" />
          </div>
        </div>
      </UCard>
    </div>

    <!-- What 82Brands set for this host (#730, D328) -->
    <AdminRuleSettings v-if="data.canTransfer && !scouts" group="host-pay" :host="slug" class="mb-6" @saved="refresh" />
    <!-- What 82Brands charges it (#731, D329): only a sys-admin sets it -->
    <AdminRuleSettings v-if="data.canTransfer && !scouts" group="host-charge" :host="slug" class="mb-6" @saved="refresh" />

    <h2 class="mb-2 text-sm font-semibold text-highlighted">
      Paid
    </h2>
    <p v-if="!paid.length" class="text-sm text-muted">
      No payouts paid yet.
    </p>
    <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
      <li v-for="p in paid" :key="p.id" class="flex flex-wrap items-center justify-between gap-2 p-3">
        <span class="min-w-0"><span class="font-medium text-highlighted">{{ p.partner }}</span> <span class="text-xs text-muted">{{ p.code }} · {{ p.stops }} {{ partsOf(p, p.stops) }}</span></span>
        <span class="text-xs text-muted">{{ p.paidAt?.slice(0, 10) }} · {{ p.method === 'paystack' ? `Paystack ${p.reference}` : p.method ? `mobile money ${p.reference}` : 'by Paystack at checkout' }}</span>
        <span class="tabular-nums">{{ staffCedis(p.amountPesewas - p.withheldPesewas - p.chargePesewas) }}<span v-if="p.splitPesewas && p.method" class="block text-xs text-muted">{{ staffCedis(p.splitPesewas) }} of it at checkout</span><span v-if="p.withheldPesewas" class="block text-xs text-muted">{{ staffCedis(p.withheldPesewas) }} withheld</span></span>
      </li>
    </ul>
  </template>
  <USkeleton v-else-if="loading === 'pending'" class="h-40 w-full" />

  <UModal :open="!!marking" :title="`Mark ${marking?.code} paid?`" :description="`${marking?.partner}: ${staffCedis(marking ? toPay(marking) : 0)}`" @update:open="v => { if (!v) marking = null }">
    <template #body>
      <p class="mb-3 text-sm">
        Send {{ staffCedis(marking ? toPay(marking) : 0) }} by mobile money first, then type the transaction reference from the send.
      </p>
      <UFormField label="Mobile-money reference" name="reference" :error="reference && !referenceOk ? '4 to 40 letters, digits, dots or dashes' : undefined">
        <UInput v-model="reference" autocomplete="off" class="w-full" />
      </UFormField>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Not yet" color="neutral" variant="ghost" @click="marking = null" />
        <UButton label="Mark paid" :disabled="!referenceOk" :loading="busy === marking?.id" @click="confirmMark" />
      </div>
    </template>
  </UModal>

  <UModal :open="!!sending" :title="`Pay ${sending?.partner} ${staffCedis(sending ? toPay(sending) : 0)} now?`" description="A Paystack transfer to their registered mobile money." @update:open="v => { if (!v) sending = null }">
    <template #body>
      <p class="text-sm">
        Paystack takes the money from the 82Brands balance and texts the business owner a code to approve it. Once they have it, it can't be called back. Above {{ staffCedis(data?.transferCapPesewas) }}, pay by hand.
      </p>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Not now" color="neutral" variant="ghost" @click="sending = null" />
        <UButton label="Send the transfer" @click="confirmSend" />
      </div>
    </template>
  </UModal>

  <UModal :open="!!deciding" :title="deciding ? `${DECIDE[deciding.outcome].title}: ${staffCedis(deciding.share.amountPesewas)}?` : ''" :description="deciding ? `${deciding.share.partner}, payment ${deciding.share.reference}` : ''" @update:open="v => { if (!v) deciding = null }">
    <template #body>
      <p class="mb-3 text-sm">
        Look the payment up in Paystack first. {{ deciding ? DECIDE[deciding.outcome].words : '' }} No money moves now.
      </p>
      <UFormField v-if="deciding?.outcome === 'made'" label="How much reached them (GH₵)" name="share-amount" class="mb-3">
        <UInput v-model.number="decideAmount" type="number" step="0.01" min="0.01" :max="deciding.share.amountPesewas / 100" class="w-40" />
      </UFormField>
      <UFormField label="What Paystack shows" name="share-note">
        <UInput v-model="decideNote" autocomplete="off" maxlength="200" class="w-full" />
      </UFormField>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Not yet" color="neutral" variant="ghost" @click="deciding = null" />
        <UButton :label="deciding ? DECIDE[deciding.outcome].button : ''" :disabled="!decideOk" :loading="!!deciding && busy === deciding.share.id" @click="confirmDecide" />
      </div>
    </template>
  </UModal>

  <UModal :open="!!writing" :title="writing ? `Write off ${monthWord(writing.month)}?` : ''" :description="writing ? `${staffCedis(writing.leftPesewas)} of the ${staffCedis(writing.amountPesewas)} charged` : ''" @update:open="v => { if (!v) writing = null }">
    <template #body>
      <p class="mb-3 text-sm">
        The host is never charged it, and it leaves Reports and Our margin for that month. No money moves now, and this can't be undone.
      </p>
      <UFormField label="Why" name="write-off-reason" help="Kept with the month and in the audit log" class="mb-3">
        <UInput v-model="writeWhy" autocomplete="off" maxlength="300" class="w-full" />
      </UFormField>
      <UCheckbox v-model="writeSure" label="This month was charged by mistake" />
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Not now" color="neutral" variant="ghost" @click="writing = null" />
        <UButton label="Write it off" color="error" :disabled="!writeSure || writeWhy.trim().length < 3" :loading="!!writing && busy === `month:${writing.month}`" @click="confirmWriteOff" />
      </div>
    </template>
  </UModal>
  </div>
</template>
