<script setup lang="ts">
/**
 * One booking for staff (#45, D104): the guest's contact and WhatsApp, the
 * stops with their partner's answer and any weather move to record (#536),
 * the quote builder for a request,
 * money and payments, cancelling, and the history. Owners and admins act;
 * members read. docs/manual/17-bookings.md
 */
import { STATUS_LABEL, staffCedis, fetchProblem } from '../../../../../shared/utils/staff'
import { NOTE_MAX, noteProblem } from '../../../../../shared/utils/notes'
import { SURPRISE_PARTNER_NOTE } from '../../../../../shared/utils/partnerPortal'
import type { InvoicePaid } from '../../../../../shared/utils/corporate'

interface Line { product: string, label: string, day: number, date: string, startTime: string | null, units: number | null, unitLabel: string | null, unitPricePesewas: number | null, nightRates?: NightRateGroup[] | null, amountPesewas: number | null, status: string, asked: boolean, partnerDueAt: string | null, declineReason: string | null, supplier: string | null, answeredAt: string | null, ownStop?: boolean, move?: { to: string, askedAt: string, answer: 'yes' | 'no' | null } | null, /** An airport pick-up's arrival (#540) */ arrival?: { flight: string, at: string, people: number, childSeats: number, bags: number, out?: true, nextDay?: true } | null }
interface Payment { reference: string, purpose: string, amountPesewas: number, status: string, channel: string | null, paidAt: string | null, createdAt: string, refundedPesewas: number, refunds: Array<{ amountPesewas: number, /** Of it, added because Paystack sends nothing under GH₵1 (#981) */ roundedUpPesewas?: number, /** Made for a cheaper day: how much is off the price so far (#1062, D395); null otherwise */ priceOffPesewas?: number | null, reason: string, status: string, createdAt: string }> }
interface Staff {
  code: string
  /** Weather changes (#590, D261) */
  staffWeatherChanges?: Array<{ id: string, kind: string, status: string, endedReason: string | null, words: string, differencePesewas: number, payPesewas: number, backPesewas: number, holdUntil: string | null, refundSentAt: string | null, askedAt: string, suppliers: Array<{ organizationId: string, name: string, role: 'stop' | 'stay' | 'swap', answer: 'yes' | 'no' | null, by: 'partner' | 'staff' | null }> }>
  status: string
  /** Booked from a surprise plan (#134, D180) */
  surprise?: boolean
  cancelReason: string | null
  theme: string
  themeName: string
  date: string
  nights: number | null
  guests: number
  totalPesewas: number | null
  /** Every tax in the total (#549, D215) */
  staffTaxes?: { netPesewas: number, taxes: Array<{ label: string, rateBp: number, amountPesewas: number }> } | null
  discountPesewas?: number
  promoCode?: string | null
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  holdExpiresAt: string | null
  quoteValidUntil: string | null
  quoteNote: string | null
  termsAccepted: boolean
  policy: { name: string, depositPercent: number, balanceDaysBefore: number | null, summary: string | null } | null
  contact: { name: string, phone: string | null, email: string | null }
  createdVia: string
  agentName: string | null
  quotedAt: string | null
  createdAt: string
  lines: Line[]
  payments: Payment[]
  paidPesewas: number
  refundedPesewas: number
  refundPendingPesewas: number
  /** The same as it goes: a refund under GH₵1 is rounded up (#981, D390) */
  onItsWayPesewas: number
  netPesewas: number
  leftPesewas: number | null
  history: Array<{ at: string, action: string, by: string | null, details: Record<string, unknown> | null, note: string | null }>
  canEdit: boolean
  guestLink: string | null
  whatsapp: string | null
  /** The company it's for, its rate card's unit prices by stop while it's quoted, and its invoices (#63, D223, D224) */
  company: { id: string, name: string, tin: string | null } | null
  cardPrices: Record<string, { unitPesewas: number, units: number | null, unitLabel: string }>
  invoices: Array<{ number: string, status: string, totalPesewas: number, issuedAt: string, voidReason: string | null, replacedBy: string | null, po: string | null, paid: { state: InvoicePaid, leftPesewas: number } }>
  /** On credit, and what credit would do (#583, D254) */
  credit?: { onCreditAt: string, dueOn: string | null, leftPesewas: number, transferredPesewas: number, overdue: boolean, chargePesewas?: number | null, backPesewas?: number, byHand?: { inPesewas: number, backPesewas: number } | null, transfers: Array<{ id: string, direction?: string, amountPesewas: number, receivedOn: string, reference: string, status: string, reverseReason: string | null }>, reminders?: string[] } | null
  creditOffer?: { days: number, leftPesewas: number, dueOn: string, totalPesewas: number | null, refusal: string | null } | null
  canRecordTransfers?: boolean
}

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const code = computed(() => String(route.params.code).toUpperCase())
const toast = useToast()
const { data: b, error, refresh } = await useFetch<Staff>(() => `/api/host/${slug.value}/bookings/${code.value}`)
// The tab title stays in browser history on shared office computers: the code only, no name
useHead({ title: () => `Booking ${code.value}` })

// A company's card prices start the quote (D223): in place of the catalogue's unit price, and of its weekend and peak nights (D313)
const quoteLines = computed(() => (b.value?.lines ?? []).map((l) => {
  const c = b.value?.cardPrices?.[l.product]
  return c ? { ...l, unitPricePesewas: c.unitPesewas, units: l.units ?? c.units, nightRates: null } : l
}))
const status = computed(() => STATUS_LABEL[b.value?.status ?? ''] ?? { label: b.value?.status ?? '', color: 'neutral' as const })
// Nothing is owed on a booking that has ended
// The server's one sum (#918, D391): bank transfers count on credit (D254), and any other's goodwill isn't asked for again
const left = computed(() => b.value?.totalPesewas != null && !['cancelled', 'refunded', 'expired'].includes(b.value.status) ? (b.value.credit?.leftPesewas ?? b.value.leftPesewas) : b.value?.credit?.chargePesewas ? b.value.credit.leftPesewas : null)
// What a no would send back: paid, less refunds already paid or on their way
const refundable = computed(() => b.value ? Math.max(0, b.value.netPesewas - b.value.refundPendingPesewas) : 0)
const dayPassed = computed(() => !!b.value && b.value.date < new Date().toISOString().slice(0, 10))
const quoting = computed(() => !!b.value?.canEdit && ['requested', 'quoted'].includes(b.value.status))
const answering = computed(() => !!b.value?.canEdit && ['awaiting_payment', 'awaiting_partner'].includes(b.value.status))
const cancellable = computed(() => !!b.value?.canEdit && ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid'].includes(b.value.status))
const cancelOpen = ref(false)
// A request, a quote, or a booked day not yet over can move to another day (#377, D145)
const movable = computed(() => !!b.value?.canEdit && ['requested', 'quoted', 'confirmed', 'balance_due', 'paid'].includes(b.value.status))
const moveOpen = ref(false)

// Send the quote or the booking again, by email (else SMS), through the outbox (#378, D146)
const resendKind = computed<'quote' | 'booking' | null>(() => {
  if (!b.value?.canEdit) return null
  if (b.value.status === 'quoted') return 'quote'
  return ['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'].includes(b.value.status) ? 'booking' : null
})
const resendBy = computed(() => b.value?.contact.email ? 'email' : b.value?.contact.phone ? 'SMS' : null)
const resendOpen = ref(false)
const resending = ref(false)
async function resend() {
  if (!resendKind.value) return
  resending.value = true
  try {
    const r = await $fetch<{ result: string }>(`/api/host/${slug.value}/bookings/${code.value}/messages`, { method: 'POST', body: { kind: resendKind.value } })
    toast.add(r.result === 'held'
      ? { title: 'Held by the outbox', description: 'Messages aren\'t live yet, so only the team\'s addresses get them. It\'s in the history.', color: 'warning' }
      : { title: 'Sent to the guest', description: 'It\'s in the history.', color: 'success' })
    resendOpen.value = false
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not sent', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    resending.value = false
  }
}

const LINE_STATUS: Record<string, string> = { held: 'Held', requested: 'Asked', to_price: 'To price', quoted: 'Quoted', accepted: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled' }
const ACTION: Record<string, string> = {
  'booking.submitted': 'Booked', 'booking.quoted': 'Quote saved', 'booking.requoted': 'Quote changed', 'booking.price_adjusted': 'Price changed', 'booking.stop_added': 'Stop added', 'booking.stop_removed': 'Stop taken off', 'booking.date_changed': 'Date changed', 'booking.message_sent': 'Sent to the guest', 'booking.refund_override': 'Terms set aside', 'payment.checkout_started': 'Checkout opened',
  'booking.move_asked': 'Guest asked to move a stop (weather)', 'booking.move_accepted': 'Weather move: yes', 'booking.move_declined': 'Weather move: no', 'booking.weather_kept': 'Guest kept the time (weather)', 'partner.move_told': 'Told about a weather move',
  'booking.weather_change_asked': 'Guest asked for a weather change', 'booking.weather_change_accepted': 'Weather change: a yes', 'booking.weather_change_declined': 'Weather change: a no', 'booking.weather_change_ended': 'Weather change ended', 'partner.change_told': 'Told about a weather change', 'payment.weather_change_refund': 'Weather change refund sent',
  'booking.confirmed': 'Confirmed', 'booking.paid': 'Paid in full', 'booking.expired': 'Let go', 'booking.cancelled': 'Cancelled',
  'booking.company_set': 'Company named', 'booking.company_removed': 'Company taken off', 'invoice.issued': 'Invoice issued', 'invoice.voided': 'Invoice voided', 'booking.on_credit': 'On credit', 'booking.transfer_recorded': 'Bank transfer recorded', 'booking.transfer_reversed': 'Bank transfer reversed', 'booking.transfer_paid_back': 'Bank transfer paid back', 'booking.charge_shares_listed': 'Shares of the charge put on the payout list', 'booking.charge_shares_taken_off': 'Shares of the charge taken off the payout list', 'invoice.sent': 'Invoice emailed', 'invoice.reminded': 'Reminder to the company',
  'booking.terms_accepted': 'Terms agreed', 'booking.line_accepted': 'Partner said yes', 'booking.line_declined': 'Partner said no',
  'booking.line_timed_out': 'Partner didn\'t answer in time', 'booking.payment_refunded': 'Payment refunded', 'payment.refund_requested': 'Refund asked',
  'payment.refund_not_started': 'Refund didn\'t start', 'payment.refund_unclear': 'Refund asked, no clear answer from Paystack: being checked', 'payment.mismatch': 'Payment didn\'t match',
  'payment.refund_processed': 'Refund paid out', 'payment.refund_failed': 'Refund failed', 'payment.notice_mismatch': 'Paystack notice didn\'t match',
  'payment.attention_resolved': 'Money problem sorted', 'payment.reconciliation_problems': 'Daily check found a problem', 'payment.reconciliation_failed': 'Daily check failed'
}
// booking.<status> (a status change the booking server writes) reads "Now: <staff words>"
const actionWords = (action: string) => ACTION[action]
  ?? (action.startsWith('booking.') && STATUS_LABEL[action.slice(8)] ? `Now: ${STATUS_LABEL[action.slice(8)]!.label}` : action)
// Detail keys in words; flags and internal fields left out
const DETAIL_KEY: Record<string, string | null> = { invoice: 'invoice', company: 'company', kind: 'what', channel: 'by', result: 'result', totalFromPesewas: 'total was', totalToPesewas: 'total now', daysBefore: 'days before', termsApply: null, why: 'why', reason: 'why', product: 'stop', validUntil: 'pay by', paystackRefundId: null, via: 'made by', with: null, payout: 'payout', paidAlready: 'paid already on', priceOffPesewas: 'refund off the price' }
const REFUND_WHY: Record<string, string> = { admin: 'by staff', late_payment: 'paid too late', partner_declined: 'partner said no', cancelled: 'cancelled', overpaid: 'paid twice' }
const REFUND_STATUS: Record<string, string> = { pending: 'on its way', processed: 'paid back', failed: 'failed, see Money that needs attention' }
const WHY: Record<string, string> = { guest: 'the guest asked', full_refund: 'full refund', timeout: 'no answer in time', partner_declined: 'partner said no' }
const when = (t: string | null) => t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''
// Statuses in staff words ("Paying now", not awaiting_payment); amounts in cedis
const detailValue = (k: string, v: unknown) => /Pesewas$/.test(k)
  ? staffCedis(Number(v))
  : (['status', 'from', 'to'].includes(k) && typeof v === 'string' && v in STATUS_LABEL ? STATUS_LABEL[v as keyof typeof STATUS_LABEL].label : String(v))
const detailWords = (d: Record<string, unknown> | null) => d
  ? Object.entries(d)
      .filter(([k, v]) => v != null && typeof v !== 'object' && typeof v !== 'boolean' && DETAIL_KEY[k] !== null)
      .map(([k, v]) => `${DETAIL_KEY[k] ?? k.replace(/Pesewas$/, '')}: ${['why', 'reason'].includes(k) && typeof v === 'string' ? (WHY[v] ?? v.replace(/_/g, ' ')) : detailValue(k, v)}`)
      .join(' · ')
  : ''
const PURPOSE: Record<string, string> = { full: 'Paid in full', deposit: 'Deposit', balance: 'Balance', share: 'A share' }
const PAYMENT_STATUS: Record<string, string> = { success: 'received', initialized: 'checkout opened, not paid', failed: 'failed', abandoned: 'left at checkout', mismatch: 'amount did not match, see Money that needs attention' }

// A no cancels the whole booking and refunds it in full (D80): ask first, showing the refund
const declining = ref<Line | null>(null)
const declineOpen = computed({ get: () => !!declining.value, set: (v: boolean) => { if (!v) declining.value = null } })
async function confirmDecline() {
  const l = declining.value
  declining.value = null
  if (l) await answer(l, 'decline')
}

async function answer(l: Line, choice: 'accept' | 'decline') {
  try {
    const r = await $fetch<{ refundsUnclear?: number }>(`/api/host/${slug.value}/bookings/${code.value}/lines/${l.product}/answer`, { method: 'POST', body: { answer: choice } })
    if (r.refundsUnclear) toast.add({ title: `${l.label}: partner said no`, description: 'The booking is cancelled. Paystack didn\'t answer clearly about the refund, so it may have gone. 82Brands is checking; don\'t send it again.', color: 'warning' })
    else toast.add({ title: choice === 'accept' ? `${l.label}: partner said yes` : `${l.label}: partner said no`, description: choice === 'decline' ? 'The booking is cancelled and everything paid goes back.' : undefined, color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not recorded', description: fetchProblem(e).message, color: 'error' })
  }
}

// A weather move the guest asked for (#536, D229): staff record the partner's yes or no (or their own, on a stop they run), before the day
const todayIso = new Date().toISOString().slice(0, 10)
const moveAsked = (l: Line) => !!l.move && !l.move.answer
const moveWaiting = (l: Line) => moveAsked(l) && l.date > todayIso
const movingLine = ref<string | null>(null)
async function answerMove(l: Line, choice: 'yes' | 'no') {
  movingLine.value = `${l.product}-${l.day}`
  try {
    await $fetch(`/api/host/${slug.value}/bookings/${code.value}/lines/${l.product}/move`, { method: 'POST', body: { answer: choice, day: l.day } })
    toast.add({ title: choice === 'yes' ? `${l.label}: moved to ${l.move?.to}` : `${l.label}: stays at ${l.startTime}`, description: 'The guest is told by text and email.', color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not recorded', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    movingLine.value = null
  }
}

// Staff notes (#379, D147): any member of the host; never shown to the guest; no card or ID numbers
const note = ref('')
const noting = ref(false)
const noteError = computed(() => note.value.trim() ? noteProblem(note.value) : null)
async function addNote() {
  if (!note.value.trim() || noteError.value) return
  noting.value = true
  try {
    await $fetch(`/api/host/${slug.value}/bookings/${code.value}/notes`, { method: 'POST', body: { body: note.value } })
    note.value = ''
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Note not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    noting.value = false
  }
}

async function copyLink() {
  if (!b.value?.guestLink) return
  await navigator.clipboard.writeText(b.value.guestLink)
  toast.add({ title: 'Guest link copied', description: 'It opens their booking page, where they can pay.', color: 'success' })
}
</script>

<template>
  <UDashboardPanel :id="`booking-${code}`">
    <template #header>
      <UDashboardNavbar :title="b ? `${b.contact.name} · ${b.code}` : code">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton :to="`/admin/${slug}/bookings`" icon="i-lucide-arrow-left" color="neutral" variant="ghost" label="Bookings" class="hidden sm:inline-flex" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'No such booking here' : 'Could not load the booking'" :description="error.statusMessage || error.message" />
      <div v-else-if="b" class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="min-w-0 space-y-4">
          <div class="flex flex-wrap items-center gap-2">
            <UBadge :color="status.color" variant="subtle" size="lg">{{ status.label }}</UBadge>
            <span class="text-sm text-muted">{{ b.themeName }} · {{ b.date }}{{ b.nights ? ` · ${b.nights} ${b.nights === 1 ? 'night' : 'nights'}` : '' }} · {{ b.guests }} {{ b.guests === 1 ? 'guest' : 'guests' }}</span>
            <UBadge v-if="b.createdVia === 'agent'" color="neutral" variant="outline" size="sm">By {{ b.agentName ?? 'an agent' }}{{ b.termsAccepted ? '' : ', terms not agreed yet' }}</UBadge>
            <span v-if="b.cancelReason" class="text-sm text-muted">({{ b.cancelReason.replace('_', ' ') }})</span>
          </div>
          <UAlert v-if="b.surprise" color="error" variant="subtle" icon="i-lucide-gift" title="A surprise" :description="SURPRISE_PARTNER_NOTE + ' Tell any partner you call for them.'" />

          <UCard :ui="{ body: 'p-0 sm:p-0' }">
            <template #header>
              <h2 class="font-semibold text-highlighted">Stops</h2>
            </template>
            <ul class="divide-y divide-default">
              <li v-for="(l, i) in b.lines" :key="`${l.product}-${i}`" class="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div class="min-w-0">
                  <p class="font-medium text-highlighted">{{ l.label }}</p>
                  <p class="text-sm text-muted">
                    {{ l.date }}{{ l.startTime ? ` ${l.startTime}` : '' }}{{ l.unitLabel ? ` · ${l.unitLabel}` : (l.units ? ` · ${l.units}` : '') }}{{ l.supplier ? ` · ${l.supplier}` : '' }}
                  </p>
                  <p v-if="nightRateWords(l.nightRates, staffCedis)" class="text-sm text-muted">{{ nightRateWords(l.nightRates, staffCedis) }}</p>
                  <p v-if="l.arrival" class="text-sm">{{ arrivalWords(l.arrival) }}</p>
                  <p v-if="l.asked && l.status === 'requested' && l.partnerDueAt" class="text-sm text-warning">Partner answers by {{ when(l.partnerDueAt) }}</p>
                  <p v-if="l.declineReason" class="text-sm text-muted">Declined ({{ l.declineReason === 'timeout' ? 'no answer in time' : 'by the partner' }})</p>
                </div>
                <div class="flex items-center gap-2">
                  <UBadge color="neutral" variant="subtle">{{ LINE_STATUS[l.status] ?? l.status }}</UBadge>
                  <span class="w-24 text-right tabular-nums">{{ staffCedis(l.amountPesewas) }}</span>
                </div>
                <div v-if="moveAsked(l)" class="w-full space-y-2">
                  <p class="text-sm text-warning">
                    Because of the weather the guest asks to move this to {{ l.move!.to }}.
                    <template v-if="!moveWaiting(l)">
                      The day has started, so it can't be recorded here: change the stop with the guest.
                    </template>
                    <template v-else>
                      {{ l.supplier && !l.ownStop ? `Call ${l.supplier}, then record their answer.` : 'Record your answer.' }}
                      Nothing moves until a yes.
                    </template>
                  </p>
                  <div v-if="b.canEdit && moveWaiting(l)" class="flex flex-wrap gap-2">
                    <UButton size="sm" icon="i-lucide-check" :label="`Yes, move it to ${l.move!.to}`" variant="soft" :loading="movingLine === `${l.product}-${l.day}`" :disabled="!!movingLine" @click="answerMove(l, 'yes')" />
                    <UButton size="sm" icon="i-lucide-x" :label="`No, keep ${l.startTime}`" color="neutral" variant="soft" :disabled="!!movingLine" @click="answerMove(l, 'no')" />
                  </div>
                </div>
                <p v-else-if="l.move?.answer" class="w-full text-sm text-muted">Weather move to {{ l.move.to }}: {{ l.move.answer === 'yes' ? 'moved' : 'not moved' }}</p>
                <div v-if="answering && l.asked && l.status === 'requested'" class="flex w-full gap-2">
                  <UButton size="sm" icon="i-lucide-check" label="Partner said yes" variant="soft" @click="answer(l, 'accept')" />
                  <UButton size="sm" icon="i-lucide-x" label="Partner said no" color="error" variant="soft" @click="declining = l" />
                </div>
              </li>
            </ul>
          </UCard>

          <!-- Weather changes (#590, D261): answers to record, the money, a refund to send -->
          <AdminWeatherChanges v-if="b.staffWeatherChanges?.length" :slug="slug" :code="b.code" :can-edit="b.canEdit" :changes="b.staffWeatherChanges" @changed="refresh()" />

          <UAlert
            v-if="quoting && dayPassed"
            color="warning"
            variant="subtle"
            icon="i-lucide-calendar-x"
            title="The day has passed"
            :description="`This ${b.status === 'quoted' ? 'quote' : 'request'} was for ${b.date}, so it can't be priced now. Change the date, or cancel it.`"
          />
          <AdminBookingQuote
            v-else-if="quoting"
            :key="`${b.status}-${b.quoteValidUntil}-${b.lines.map(l => l.product).join()}-${b.company?.id ?? ''}`"
            :slug="slug"
            :code="b.code"
            :status="b.status"
            :date="b.date"
            :nights="b.nights"
            :lines="quoteLines"
            :quote-valid-until="b.quoteValidUntil"
            :quote-note="b.quoteNote"
            :policy="b.policy"
            @saved="refresh"
          />
          <UAlert v-else-if="b.status === 'quoted'" color="info" variant="subtle" :title="`Quoted: pay by ${b.quoteValidUntil}`" :description="b.quoteNote ?? undefined" />

          <UCard>
            <template #header>
              <h2 class="font-semibold text-highlighted">History</h2>
            </template>
            <ol class="space-y-2 text-sm">
              <li v-for="(h, i) in b.history" :key="i" class="flex flex-wrap gap-x-2">
                <span class="w-28 shrink-0 text-muted">{{ when(h.at) }}</span>
                <span class="font-medium">{{ h.action === 'note' ? 'Note' : actionWords(h.action) }}</span>
                <span v-if="h.by" class="text-muted">by {{ h.by }}</span>
                <span v-if="h.note" class="w-full whitespace-pre-line pl-30 sm:pl-30">{{ h.note }}</span>
                <span v-if="detailWords(h.details)" class="w-full pl-30 text-xs text-muted sm:w-auto sm:pl-0">{{ detailWords(h.details) }}</span>
              </li>
              <li v-if="!b.history.length" class="text-muted">Nothing recorded yet.</li>
            </ol>
            <form class="mt-4 space-y-2 border-t border-default pt-4" @submit.prevent="addNote">
              <UFormField label="Add a note" :help="noteError ?? 'For staff only; the guest never sees it. No card or ID numbers.'" :error="!!noteError">
                <UTextarea v-model="note" :rows="2" :maxlength="NOTE_MAX" placeholder="For example: guest asked for a vegetarian lunch" class="w-full" />
              </UFormField>
              <UButton type="submit" label="Add note" icon="i-lucide-sticky-note" size="sm" :loading="noting" :disabled="!note.trim() || !!noteError" />
            </form>
          </UCard>
        </div>

        <div class="space-y-4">
          <UCard>
            <template #header>
              <h2 class="font-semibold text-highlighted">Guest</h2>
            </template>
            <div class="space-y-2 text-sm">
              <p class="font-medium text-highlighted">{{ b.contact.name }}</p>
              <p v-if="b.contact.phone"><a :href="`tel:${b.contact.phone}`" class="text-primary hover:underline">{{ b.contact.phone }}</a></p>
              <p v-if="b.contact.email"><a :href="`mailto:${b.contact.email}`" class="text-primary hover:underline">{{ b.contact.email }}</a></p>
              <div v-if="b.canEdit" class="flex flex-wrap gap-2 pt-2">
                <UButton v-if="b.whatsapp" :to="b.whatsapp" target="_blank" icon="i-simple-icons-whatsapp" :label="b.status === 'quoted' ? 'Send the quote on WhatsApp' : 'WhatsApp the guest'" size="sm" />
                <UButton icon="i-lucide-link" label="Copy their link" color="neutral" variant="outline" size="sm" @click="copyLink" />
                <UButton v-if="resendKind && resendBy" :icon="resendBy === 'email' ? 'i-lucide-mail' : 'i-lucide-message-square'" :label="`${resendBy === 'email' ? 'Email' : 'Text'} ${resendKind === 'quote' ? 'the quote' : 'their booking'}`" color="neutral" variant="outline" size="sm" @click="resendOpen = true" />
              </div>
              <p v-if="b.canEdit && !b.whatsapp" class="text-xs text-muted">No WhatsApp number: copy the link and send it by email.</p>
            </div>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold text-highlighted">Money</h2>
            </template>
            <dl class="grid grid-cols-2 gap-y-1 text-sm">
              <template v-if="b.discountPesewas && b.totalPesewas != null">
                <dt class="text-muted">Before money off</dt><dd class="text-right tabular-nums">{{ staffCedis(b.totalPesewas + b.discountPesewas) }}</dd>
                <dt class="text-muted">{{ b.promoCode ? `Code ${b.promoCode}` : 'Link offer' }}</dt><dd class="text-right tabular-nums">−{{ staffCedis(b.discountPesewas) }}</dd>
              </template>
              <dt class="text-muted">Total</dt><dd class="text-right tabular-nums">{{ staffCedis(b.totalPesewas) }}</dd>
              <template v-if="b.staffTaxes">
                <template v-for="t in b.staffTaxes.taxes" :key="t.label">
                  <dt class="pl-3 text-xs text-muted">includes {{ t.label }} {{ percentOf(t.rateBp) }}</dt><dd class="text-right text-xs tabular-nums text-muted">{{ staffCedis(t.amountPesewas) }}</dd>
                </template>
                <dt class="pl-3 text-xs text-muted">before taxes</dt><dd class="text-right text-xs tabular-nums text-muted">{{ staffCedis(b.staffTaxes.netPesewas) }}</dd>
              </template>
              <dt class="text-muted">Paid</dt><dd class="text-right tabular-nums">{{ staffCedis(b.paidPesewas) }}</dd>
              <template v-if="b.credit?.transferredPesewas">
                <dt class="text-muted">By bank transfer</dt><dd class="text-right tabular-nums">{{ staffCedis(b.credit.transferredPesewas) }}</dd>
              </template>
              <dt v-if="b.refundedPesewas" class="text-muted">Refunded</dt><dd v-if="b.refundedPesewas" class="text-right tabular-nums">{{ staffCedis(b.refundedPesewas) }}</dd>
              <dt v-if="b.onItsWayPesewas" class="text-muted">Refund on its way</dt><dd v-if="b.onItsWayPesewas" class="text-right tabular-nums">{{ staffCedis(b.onItsWayPesewas) }}</dd>
              <template v-if="b.credit?.chargePesewas">
                <dt class="text-muted">Cancellation charge</dt><dd class="text-right tabular-nums">{{ staffCedis(b.credit.chargePesewas) }}</dd>
              </template>
              <dt class="font-medium">Left to pay</dt><dd class="text-right font-medium tabular-nums">{{ staffCedis(left) }}<span v-if="left && b.balanceDueDate" class="block text-xs font-normal text-muted">by {{ b.balanceDueDate }}</span></dd>
            </dl>
            <ul v-if="b.payments.length" class="mt-3 space-y-2 border-t border-default pt-3 text-sm">
              <li v-for="p in b.payments" :key="p.reference">
                <div class="flex justify-between gap-2">
                  <span>{{ PURPOSE[p.purpose] ?? p.purpose }} · <span class="text-muted">{{ p.reference }}</span></span>
                  <span class="tabular-nums">{{ staffCedis(p.amountPesewas) }}</span>
                </div>
                <p class="text-xs text-muted">{{ PAYMENT_STATUS[p.status] ?? p.status }}{{ p.channel ? ` · ${p.channel.replace('_', ' ')}` : '' }}{{ p.paidAt ? ` · ${when(p.paidAt)}` : '' }}</p>
                <p v-for="(r, i) in p.refunds" :key="i" class="text-xs text-muted">Refund {{ staffCedis(r.amountPesewas) }}{{ r.roundedUpPesewas ? ` (${staffCedis(r.amountPesewas - r.roundedUpPesewas)} rounded up)` : '' }}, {{ r.priceOffPesewas == null ? REFUND_WHY[r.reason] ?? r.reason : `for a cheaper day (${staffCedis(r.priceOffPesewas)} off the price so far)` }}: {{ REFUND_STATUS[r.status] ?? r.status }}</p>
              </li>
            </ul>
            <p v-if="b.policy" class="mt-3 border-t border-default pt-3 text-xs text-muted">{{ b.policy.name }}{{ b.policy.summary ? `: ${b.policy.summary}` : '' }}</p>
          </UCard>

          <AdminBookingCompany :slug="slug" :code="b.code" :status="b.status" :can-edit="b.canEdit" :company="b.company" :carded="Object.keys(b.cardPrices ?? {}).length > 0" :invoices="b.invoices ?? []" :credit="b.credit" :credit-offer="b.creditOffer" :can-record-transfers="b.canRecordTransfers" @changed="refresh" />

          <UButton v-if="movable" block color="neutral" variant="outline" icon="i-lucide-calendar-sync" label="Change the date" @click="moveOpen = true" />
          <UButton v-if="cancellable" block color="error" variant="outline" icon="i-lucide-ban" label="Cancel the booking" @click="cancelOpen = true" />
          <p v-if="!b.canEdit" class="text-sm text-muted">You can see this booking. Owners and admins of this organisation can quote, change the date, answer for partners and cancel.</p>
        </div>
      </div>
      <AdminBookingMove v-if="b" v-model:open="moveOpen" :slug="slug" :code="b.code" :date="b.date" :staff-priced="['requested', 'quoted'].includes(b.status) || !!b.quotedAt" @done="refresh" />
      <AdminBookingCancel v-if="b" v-model:open="cancelOpen" :slug="slug" :code="b.code" @done="refresh" />
      <UModal v-model:open="resendOpen" :title="`Send ${resendKind === 'quote' ? 'the quote' : 'their booking'} again?`" description="Through the outbox: until messages are live, only the team's addresses get it.">
        <template #body>
          <p class="text-sm">
            {{ resendKind === 'quote' ? 'The stops, the total, what to pay and by when, your note, and their link' : 'The day, the stops, what\'s paid and what\'s left, and their link' }},
            by {{ resendBy }} to {{ resendBy === 'email' ? b?.contact.email : b?.contact.phone }}.
          </p>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Don't send" color="neutral" variant="ghost" @click="resendOpen = false" />
            <UButton label="Send" icon="i-lucide-send" :loading="resending" @click="resend" />
          </div>
        </template>
      </UModal>
      <UModal v-model:open="declineOpen" :title="`Did the partner say no to ${declining?.label ?? 'this stop'}?`" description="A no cancels the whole booking.">
        <template #body>
          <p class="text-sm">
            {{ refundable ? `Everything paid, ${staffCedis(refundable)}, goes back to the guest through Paystack.` : 'Nothing has been paid, so nothing goes back.' }}
            This can't be undone. Ring the guest first if they might swap the stop instead.
          </p>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Keep waiting" color="neutral" variant="ghost" @click="declining = null" />
            <UButton label="Yes, cancel and refund" color="error" @click="confirmDecline" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
