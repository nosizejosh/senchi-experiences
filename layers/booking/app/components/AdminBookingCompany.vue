<script setup lang="ts">
/**
 * The company a booking is for and its invoices (#63, D223, D224), on the
 * staff booking page. Owners and admins name the company (its rate card
 * then starts the quote), issue the invoice with the company's purchase-order
 * number, download it and void it with a reason. The company changes only
 * while no invoice is in force.
 */
import { fetchProblem, staffCedis } from '../../shared/utils/staff'
import { PAID_WORDS, PO_RE, type InvoicePaid } from '../../shared/utils/corporate'

interface Invoice { number: string, status: string, totalPesewas: number, issuedAt: string, voidReason: string | null, replacedBy: string | null, po: string | null, lastSentAt?: string | null, sentCount?: number, lastSendResult?: 'sent' | 'held' | null, emailable?: boolean, share?: boolean, outOfDate?: boolean, sharePesewas?: number | null, paid: { state: InvoicePaid, leftPesewas: number } }
interface ChargeShares { listed: boolean, startsOn: boolean, partners: Array<{ name: string, amountPesewas: number | null }>, hostPesewas: number, payouts: Array<{ code: string, open: boolean }>, hostBefore: string[] }
const props = defineProps<{
  slug: string
  code: string
  status: string
  canEdit: boolean
  company: { id: string, name: string, tin: string | null, billingEmail?: string | null } | null
  carded: boolean
  invoices: Invoice[]
  /** On credit (#583, D254) */
  credit?: { onCreditAt: string, dueOn: string | null, leftPesewas: number, transferredPesewas: number, overdue: boolean, /** Cancelled, with the app invoicing the charge (#632, D287) */ chargePesewas?: number | null, /** Transfers above the charge, to pay back by bank */ backPesewas?: number, /** Cancelled and settled by Finance outside the app: the most to record in and back (#801, D369) */ byHand?: { inPesewas: number, backPesewas: number, /** The partners' and host's shares of the charge (#921, D394) */ shares?: ChargeShares | null } | null, transfers: Array<{ id: string, direction?: string, amountPesewas: number, receivedOn: string, reference: string, status: string, reverseReason: string | null }>, /** The company's reminders, in words (#633) */ reminders?: string[] } | null
  /** What credit would do for a company with terms; `refusal` says why not */
  creditOffer?: { days: number, leftPesewas: number, dueOn: string, totalPesewas: number | null, refusal: string | null } | null
  canRecordTransfers?: boolean
}>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const ended = computed(() => ['cancelled', 'refunded', 'expired'].includes(props.status))
const inForce = computed(() => props.invoices.find(i => i.status === 'issued') ?? null)
const canName = computed(() => props.canEdit && !ended.value && !inForce.value)
// A cancelled booking's charge can be invoiced again once its invoice is voided (#632)
const canIssue = computed(() => props.canEdit && !!props.company && (!['requested', 'cancelled', 'refunded', 'expired'].includes(props.status) || (!!props.credit?.chargePesewas && !inForce.value)))

const companies = ref<Array<{ label: string, value: string }> | null>(null)
const choosing = ref(false)
const choice = ref<string | undefined>()
async function startChoosing() {
  choosing.value = true
  if (companies.value) return
  try {
    const r = await $fetch<{ companies: Array<{ id: string, name: string, active: boolean }> }>(`/api/host/${props.slug}/companies`)
    companies.value = r.companies.filter(c => c.active).map(c => ({ label: c.name, value: c.id }))
  }
  catch (e) {
    choosing.value = false
    toast.add({ title: 'Could not load the companies', description: fetchProblem(e).message, color: 'error' })
  }
}
const busy = ref(false)
async function setCompany(accountId: string | null) {
  busy.value = true
  try {
    const r = await $fetch<{ company?: string, teamBudgetSet?: boolean }>(`/api/host/${props.slug}/bookings/${props.code}/company`, { method: 'POST', body: { accountId } })
    // A team trip with no budget took the company's default allowance (#614, D253)
    if (r.teamBudgetSet) toast.add({ title: 'Team budget set', description: `${r.company}'s allowance per person is now the trip's team budget. The organisers can change it.`, color: 'success' })
    choosing.value = false
    choice.value = undefined
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not changed', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}

const po = ref('')
const poProblem = computed(() => po.value.trim() && !PO_RE.test(po.value.trim()) ? 'Letters, digits, spaces and / . _ # -, up to 40' : null)
async function issue() {
  busy.value = true
  try {
    const r = await $fetch<{ number: string, replaced: string | null }>(`/api/host/${props.slug}/bookings/${props.code}/invoices`, { method: 'POST', body: { po: po.value.trim() || null } })
    toast.add({ title: `Invoice ${r.number} issued`, description: r.replaced ? `${r.replaced} is void: it named the booking as it was.` : 'Download it and send it to the company.', color: 'success' })
    po.value = ''
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'No invoice issued', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}

const voiding = ref<string | null>(null)
const voidOpen = computed({ get: () => !!voiding.value, set: (v: boolean) => { if (!v) voiding.value = null } })
const reason = ref('')
async function confirmVoid() {
  const n = voiding.value
  if (!n) return
  busy.value = true
  try {
    await $fetch(`/api/host/${props.slug}/invoices/${n}/void`, { method: 'POST', body: { reason: reason.value } })
    voiding.value = null
    reason.value = ''
    toast.add({ title: `${n} is void`, description: 'It is kept, marked void. Its number is never used again.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not voided', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
/* Credit terms (#583, D254): confirm on credit (owners and admins), record and reverse bank transfers (sys-admins) */
const creditOpen = ref(false)
const owes = ref(false)
async function confirmCredit() {
  busy.value = true
  try {
    const r = await $fetch<{ status: string, creditDueOn: string }>(`/api/host/${props.slug}/bookings/${props.code}/credit`, { method: 'POST', body: { confirm: true, expectPesewas: props.creditOffer!.totalPesewas } })
    creditOpen.value = false
    owes.value = false
    toast.add({ title: 'Confirmed on credit', description: `The company owes it by ${r.creditDueOn}.`, color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not confirmed', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
const transfer = reactive({ cedis: '', receivedOn: new Date().toISOString().slice(0, 10), reference: '', seen: false })
/* The shares of a charge settled by hand (#921, D394): nothing to say when there are none, or they are on the list */
const shares = computed(() => props.credit?.byHand?.shares ?? null)
const hasShares = computed(() => !!shares.value && !shares.value.listed && (shares.value.partners.length > 0 || shares.value.hostPesewas > 0))
const listShares = ref(true)
watch(() => shares.value?.startsOn, (on) => { listShares.value = on ?? true }, { immediate: true })
const transferPesewas = computed(() => {
  const n = Number(transfer.cedis.replace(/[,\s]/g, ''))
  return transfer.cedis.trim() && Number.isFinite(n) ? Math.round(n * 100) : null
})
async function recordTransfer() {
  busy.value = true
  try {
    const r = await $fetch<{ leftPesewas: number, paid: boolean }>(`/api/host/${props.slug}/bookings/${props.code}/transfers`, { method: 'POST', body: { amountPesewas: transferPesewas.value, receivedOn: transfer.receivedOn, reference: transfer.reference, seen: true, ...(hasShares.value ? { shares: listShares.value } : {}) } })
    const listed = hasShares.value && listShares.value
    Object.assign(transfer, { cedis: '', reference: '', seen: false })
    toast.add({ title: 'Transfer recorded', description: r.paid ? 'The booking is paid in full.' : props.credit?.byHand ? `It counts in the monthly totals on the day it reached the account.${listed ? ' The shares join the payout list when it is next built.' : ''}` : `${staffCedis(r.leftPesewas)} is left to pay.`, color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not recorded', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
const sharesOpen = ref(false)
async function setShares(on: boolean) {
  busy.value = true
  try {
    await $fetch(`/api/host/${props.slug}/bookings/${props.code}/charge-shares`, { method: 'POST', body: { on } })
    sharesOpen.value = false
    toast.add({ title: on ? 'On the payout list' : 'Off the payout list', description: on ? 'The shares join when the list is next built. Nothing is paid until someone pays them there.' : 'Pay them by hand.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not changed', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
/* Money paid back by bank after a cancellation (#632, D287): recorded once a person has sent it */
const payback = reactive({ cedis: '', sentOn: new Date().toISOString().slice(0, 10), reference: '', sent: false })
watch(() => props.credit?.backPesewas, (n) => { payback.cedis = n ? String(n / 100) : '' }, { immediate: true })
const paybackPesewas = computed(() => {
  const n = Number(payback.cedis.replace(/[,\s]/g, ''))
  return payback.cedis.trim() && Number.isFinite(n) ? Math.round(n * 100) : null
})
async function recordPayback() {
  busy.value = true
  try {
    const r = await $fetch<{ leftPesewas: number }>(`/api/host/${props.slug}/bookings/${props.code}/paybacks`, { method: 'POST', body: { amountPesewas: paybackPesewas.value, sentOn: payback.sentOn, reference: payback.reference, sent: true } })
    // By hand nothing says how much is left to pay back, so the box starts empty again (#801)
    Object.assign(payback, { reference: '', sent: false, ...(props.credit?.byHand ? { cedis: '' } : {}) })
    toast.add({ title: 'Payback recorded', description: props.credit?.byHand ? 'It counts in the monthly totals on the day it left the account.' : r.leftPesewas ? `${staffCedis(r.leftPesewas)} is still to pay back.` : 'Everything owed back has gone.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not recorded', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
const reversing = ref<string | null>(null)
const reverseOpen = computed({ get: () => !!reversing.value, set: (v: boolean) => { if (!v) reversing.value = null } })
const reverseWhy = ref('')
async function reverseTransfer() {
  busy.value = true
  try {
    await $fetch(`/api/host/${props.slug}/transfers/${reversing.value}/reverse`, { method: 'POST', body: { reason: reverseWhy.value } })
    reversing.value = null
    reverseWhy.value = ''
    toast.add({ title: 'Transfer reversed', description: 'It is kept, marked reversed, and no longer counts.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not reversed', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}

/* Emailing the invoice in force to the company's billing email (#584, D255), through the outbox */
const sending = ref<string | null>(null)
const sendOpen = computed({ get: () => !!sending.value, set: (v: boolean) => { if (!v) sending.value = null } })
async function sendInvoice() {
  busy.value = true
  try {
    const r = await $fetch<{ result: 'sent' | 'held' }>(`/api/host/${props.slug}/invoices/${sending.value}/send`, { method: 'POST', body: { confirm: true } })
    toast.add({ title: r.result === 'held' ? 'Held in the outbox' : 'Invoice emailed', description: r.result === 'held' ? 'Messages aren\'t live here, so only the team\'s addresses get mail. It is in the history.' : `Sent to ${props.company?.billingEmail} with the PDF.`, color: r.result === 'held' ? 'warning' : 'success' })
    sending.value = null
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not sent', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}

const PAID_COLOR: Record<InvoicePaid, 'success' | 'warning' | 'neutral' | 'error'> = { paid: 'success', part: 'warning', unpaid: 'error', void: 'neutral', ended: 'neutral' }
</script>

<template>
  <UCard>
    <template #header>
      <h2 class="font-semibold text-highlighted">Company</h2>
    </template>
    <div class="space-y-3 text-sm">
      <div v-if="company" class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <NuxtLink :to="`/admin/${slug}/companies/${company.id}`" class="font-medium text-primary hover:underline">{{ company.name }}</NuxtLink>
          <p class="text-xs text-muted">{{ company.tin ? `TIN ${company.tin}` : 'No TIN' }}<template v-if="['requested', 'quoted'].includes(status)"> · {{ carded ? 'their rate card starts the quote' : 'no rate card on this date' }}</template></p>
        </div>
        <div v-if="canName" class="flex gap-1">
          <UButton size="xs" color="neutral" variant="ghost" label="Change" @click="startChoosing" />
          <UButton size="xs" color="neutral" variant="ghost" label="None" :loading="busy" @click="setCompany(null)" />
        </div>
      </div>
      <p v-else class="text-muted">Not for a company.<UButton v-if="canName" size="xs" variant="link" label="Name one" @click="startChoosing" /></p>
      <div v-if="choosing" class="flex gap-2">
        <USelectMenu v-model="choice" :items="companies ?? []" value-key="value" placeholder="Choose a company" class="grow" :loading="!companies" />
        <UButton size="sm" label="Save" :disabled="!choice" :loading="busy" @click="setCompany(choice!)" />
      </div>
      <p v-if="canEdit && inForce && !ended" class="text-xs text-muted">Void {{ inForce.number }} to change the company.</p>

      <ul v-if="invoices.length" class="space-y-2 border-t border-default pt-3">
        <li v-for="i in invoices" :key="i.number">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <a :href="`/api/host/${slug}/invoices/${i.number}`" class="font-medium text-primary hover:underline">{{ i.number }}</a>
            <span class="flex items-center gap-2">
              <UBadge :color="PAID_COLOR[i.paid.state]" variant="subtle" size="sm">{{ PAID_WORDS[i.paid.state] }}</UBadge>
              <span class="tabular-nums" :class="i.status === 'void' ? 'text-muted line-through' : ''">{{ staffCedis(i.totalPesewas) }}</span>
            </span>
          </div>
          <p class="text-xs text-muted">
            <template v-if="i.share">The company's share of the team trip · </template>Issued {{ i.issuedAt.slice(0, 10) }}{{ i.po ? ` · purchase order ${i.po}` : '' }}<template v-if="i.status === 'issued' && i.paid.leftPesewas"> · {{ staffCedis(i.paid.leftPesewas) }} left to pay</template><template v-if="i.status === 'void'"> · void: {{ i.voidReason }}</template>
          </p>
          <p v-if="i.outOfDate" class="text-xs text-warning">Out of date: the company's share is now {{ staffCedis(i.sharePesewas ?? null) }}. Issue it again.</p>
          <p v-if="i.lastSentAt" class="text-xs text-muted">{{ i.lastSendResult === 'held' ? 'Held in the outbox' : i.lastSendResult ? 'Emailed' : 'Emailed or held' }} {{ i.lastSentAt.slice(0, 10) }}<template v-if="(i.sentCount ?? 0) > 1"> ({{ i.sentCount }} times)</template></p>
          <div v-if="canEdit && i.status === 'issued'" class="flex gap-3">
            <UButton v-if="(!ended || credit?.chargePesewas) && i.emailable" size="xs" variant="link" icon="i-lucide-mail" label="Email it" class="px-0" @click="sending = i.number" />
            <UButton size="xs" color="error" variant="link" label="Void it" class="px-0" @click="voiding = i.number" />
          </div>
        </li>
      </ul>

      <div v-if="credit" class="space-y-2 border-t border-default pt-3">
        <p class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{ credit.chargePesewas ? `Cancellation charge ${staffCedis(credit.chargePesewas)}` : credit.byHand ? 'On credit, settled by hand' : 'On credit' }}</span>
          <UBadge v-if="credit.overdue" color="error" variant="subtle" size="sm">Overdue</UBadge>
          <span v-if="!credit.byHand" class="text-muted">{{ credit.leftPesewas ? `${staffCedis(credit.leftPesewas)} left, due by ${credit.dueOn}` : 'nothing left to pay' }}</span>
        </p>
        <p v-for="r in credit.reminders ?? []" :key="r" class="text-xs text-muted">{{ r }}</p>
        <ul v-if="credit.transfers.length" class="space-y-1 text-xs">
          <li v-for="t in credit.transfers" :key="t.id" class="flex flex-wrap items-center justify-between gap-2">
            <span :class="t.status === 'reversed' ? 'text-muted line-through' : ''">{{ t.direction === 'out' ? 'Paid back by bank' : 'Bank transfer' }} {{ t.reference }} · {{ t.receivedOn }}</span>
            <span class="flex items-center gap-1">
              <span class="tabular-nums" :class="t.status === 'reversed' ? 'text-muted line-through' : ''">{{ t.direction === 'out' ? '−' : '' }}{{ staffCedis(t.amountPesewas) }}</span>
              <UButton v-if="canRecordTransfers && t.status === 'received'" size="xs" color="error" variant="link" label="Reverse" @click="reversing = t.id" />
            </span>
            <span v-if="t.status === 'reversed'" class="w-full text-muted">Reversed: {{ t.reverseReason }}</span>
          </li>
        </ul>
        <p v-if="credit.byHand" class="text-xs text-muted">Finance invoices any charge and pays transfers back outside the app. Record here what moved by bank, so the monthly totals are right.{{ credit.byHand.backPesewas ? ` ${company?.name ?? 'The company'} has ${staffCedis(credit.byHand.backPesewas)} in by bank.` : '' }}</p>
        <div v-if="shares?.listed || shares?.payouts.length" class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>{{ shares.payouts.length ? `Shares of the charge: on ${shares.payouts.map(p => p.open ? p.code : `${p.code} (sent or paid)`).join(' and ')}.` : 'The partners\' and host\'s shares join the payout list when it is next built.' }}</span>
          <UButton v-if="canRecordTransfers && shares.listed && shares.payouts.every(p => p.open)" size="xs" color="neutral" variant="link" label="Take them off" :loading="busy" @click="setShares(false)" />
        </div>
        <p v-if="shares?.hostBefore.length" class="text-xs text-warning">The host was paid on {{ shares.hostBefore.join(' and ') }} before all of this came in. If the charge is more than it was then, pay the host the rest by hand.</p>
        <div v-if="hasShares && credit.byHand?.backPesewas" class="space-y-1 text-xs">
          <p class="text-warning">These shares of the charge aren't on the payout list:</p>
          <AdminChargeShares :shares="shares!" />
          <UButton v-if="canRecordTransfers" size="xs" color="neutral" variant="outline" label="Put the shares on the payout list" @click="sharesOpen = true" />
        </div>
        <p v-if="credit.backPesewas" class="font-medium text-warning">{{ staffCedis(credit.backPesewas) }} to pay back to {{ company?.name ?? 'the company' }} by bank.</p>
        <form v-if="canRecordTransfers && (credit.backPesewas || credit.byHand?.backPesewas)" class="space-y-2" @submit.prevent="recordPayback">
          <p v-if="credit.byHand" class="text-xs font-medium">Paid back to the company</p>
          <p class="text-xs text-muted">Send it from 82Brands' account first, then record it here. The app doesn't send it.</p>
          <div class="flex flex-wrap gap-2">
            <UFormField label="Amount, GH₵" name="paybackAmount" class="grow">
              <UInput v-model="payback.cedis" inputmode="decimal" class="w-full" />
            </UFormField>
            <UFormField label="Left the account on" name="sentOn">
              <UInput v-model="payback.sentOn" type="date" />
            </UFormField>
          </div>
          <UFormField label="The bank's reference" name="paybackReference">
            <UInput v-model="payback.reference" class="w-full" maxlength="40" />
          </UFormField>
          <UCheckbox v-model="payback.sent" label="I have sent this from the account" />
          <UButton type="submit" size="sm" icon="i-lucide-landmark" label="Record the payback" :loading="busy" :disabled="!payback.sent || !paybackPesewas || payback.reference.trim().length < 3" />
        </form>
        <form v-if="canRecordTransfers && (credit.leftPesewas > 0 || credit.chargePesewas != null || credit.byHand?.inPesewas)" class="space-y-2" @submit.prevent="recordTransfer">
          <p v-if="credit.byHand" class="text-xs font-medium">Received from the company, such as the charge</p>
          <p class="text-xs text-muted">Record a bank transfer only once you have seen it in 82Brands' account.{{ credit.chargePesewas != null ? ' One that arrived before the cancellation counts too: what is above the charge is then to be paid back.' : '' }}</p>
          <div class="flex flex-wrap gap-2">
            <UFormField label="Amount, GH₵" name="transferAmount" class="grow">
              <UInput v-model="transfer.cedis" inputmode="decimal" class="w-full" />
            </UFormField>
            <UFormField label="Reached the account on" name="receivedOn">
              <UInput v-model="transfer.receivedOn" type="date" />
            </UFormField>
          </div>
          <UFormField label="The bank's reference" name="reference">
            <UInput v-model="transfer.reference" class="w-full" maxlength="40" />
          </UFormField>
          <UCheckbox v-model="transfer.seen" label="I have seen this transfer in the account" />
          <div v-if="hasShares" class="space-y-1">
            <UCheckbox v-model="listShares" label="Put the partners' and host's shares on the payout list" description="Untick it if they have been paid by hand." />
            <AdminChargeShares :shares="shares!" class="ps-6" />
          </div>
          <UButton type="submit" size="sm" icon="i-lucide-landmark" label="Record the transfer" :loading="busy" :disabled="!transfer.seen || !transferPesewas || transfer.reference.trim().length < 3" />
        </form>
      </div>
      <div v-else-if="creditOffer" class="space-y-1 border-t border-default pt-3 text-xs text-muted">
        <p>Credit: {{ creditOffer.days }} days after the trip; {{ staffCedis(creditOffer.leftPesewas) }} left.</p>
        <p v-if="creditOffer.refusal">{{ creditOffer.refusal }}</p>
        <UButton v-else size="sm" icon="i-lucide-handshake" label="Confirm on credit" @click="creditOpen = true" />
      </div>

      <form v-if="canIssue" class="space-y-2 border-t border-default pt-3" @submit.prevent="issue">
        <UFormField label="Their purchase-order number" name="po" :help="poProblem ?? 'If they gave one'" :error="!!poProblem">
          <UInput v-model="po" class="w-full" maxlength="40" />
        </UFormField>
        <UButton type="submit" size="sm" icon="i-lucide-file-text" :label="inForce ? 'Issue it again' : 'Issue the invoice'" :loading="busy" :disabled="!!poProblem" />
        <p v-if="credit?.chargePesewas" class="text-xs text-muted">For the cancellation charge.</p>
        <p v-else-if="inForce" class="text-xs text-muted">Only if the booking changed: the new invoice replaces {{ inForce.number }}, which becomes void.</p>
      </form>
    </div>

    <UModal v-if="creditOffer && !creditOffer.refusal" v-model:open="creditOpen" title="Confirm on credit?" description="The booking is confirmed with no money in, and stays on credit until it is paid or cancelled.">
      <template #body>
        <p class="text-sm">{{ company?.name }} owes <b>{{ staffCedis(creditOffer.totalPesewas) }}</b> by <b>{{ creditOffer.dueOn }}</b>, against {{ inForce?.number }}. The places are taken now, and partners are paid as for any confirmed booking.</p>
        <UCheckbox v-model="owes" class="mt-3" :label="`${company?.name} has agreed to pay this by ${creditOffer.dueOn}`" />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="creditOpen = false" />
          <UButton label="Confirm on credit" :loading="busy" :disabled="!owes" @click="confirmCredit" />
        </div>
      </template>
    </UModal>

    <UModal v-if="shares" v-model:open="sharesOpen" title="Put the shares on the payout list?" description="Only if they haven't been paid by hand. Nothing is paid until someone pays them on the list.">
      <template #body>
        <AdminChargeShares :shares="shares" class="text-sm" />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="sharesOpen = false" />
          <UButton label="Put them on the list" :loading="busy" @click="setShares(true)" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="sendOpen" :title="`Email ${sending}?`" description="With the PDF attached and the pay link while money is left. Through the outbox: until messages are live, only the team's addresses get mail.">
      <template #body>
        <p v-if="company?.billingEmail" class="text-sm">{{ sending }} for <b>{{ staffCedis(invoices.find(x => x.number === sending)?.totalPesewas ?? null) }}</b>, to <b>{{ company.billingEmail }}</b>, {{ company.name }}'s billing email.</p>
        <p v-else class="text-sm">{{ company?.name }} has no billing email. Add it on <NuxtLink :to="`/admin/${slug}/companies/${company?.id}`" class="text-primary underline">the company's page</NuxtLink> first.</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="sending = null" />
          <UButton label="Send" icon="i-lucide-send" :loading="busy" :disabled="!company?.billingEmail" @click="sendInvoice" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="reverseOpen" title="Reverse this transfer?" description="It is kept, marked reversed, and no longer counts towards what the booking has received.">
      <template #body>
        <UFormField label="Why" name="reverseWhy" help="3 to 300 characters; kept with it and in the history">
          <UInput v-model="reverseWhy" class="w-full" maxlength="300" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep it" color="neutral" variant="ghost" @click="reversing = null" />
          <UButton label="Reverse it" color="error" :loading="busy" :disabled="reverseWhy.trim().length < 3" @click="reverseTransfer" />
        </div>
      </template>
    </UModal>

    <UModal v-model:open="voidOpen" :title="`Void ${voiding}?`" description="It is kept, marked void, and its number is never used again.">
      <template #body>
        <UFormField label="Why" name="reason" help="3 to 300 characters; on the invoice and in the history">
          <UInput v-model="reason" class="w-full" maxlength="300" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep it" color="neutral" variant="ghost" @click="voiding = null" />
          <UButton label="Void it" color="error" :loading="busy" :disabled="reason.trim().length < 3" @click="confirmVoid" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
