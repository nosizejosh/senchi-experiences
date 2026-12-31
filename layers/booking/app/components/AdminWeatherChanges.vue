<script setup lang="ts">
/**
 * Weather changes on staff's booking page (#590, D261): each change the guest
 * asked (the next day, one more night, or a swap), who must say yes and who
 * has, the money, and the deadline. Owners and admins record a supplier's yes
 * or no for a partner with no login, a stop or stay the host runs, or a
 * partner who answered by phone (D229); and send what a change owes back,
 * with two-step sign-in (D104). A payment for a change that bought nothing,
 * left for a person by System → Weather (D268), is refunded here too.
 */
import { staffCedis, fetchProblem } from '../../shared/utils/staff'

interface Supplier { organizationId: string, name: string, role: 'stop' | 'stay' | 'swap', answer: 'yes' | 'no' | null, by: 'partner' | 'staff' | null }
interface Change { id: string, kind: string, status: string, endedReason: string | null, words: string, differencePesewas: number, payPesewas: number, backPesewas: number, /** What the refund really sends, with small parts rounded up, and what of it a person pays (#981, D390) */ sends?: { sendsPesewas: number, byHandPesewas: number } | null, holdUntil: string | null, refundSentAt: string | null, askedAt: string, suppliers: Supplier[], /** Each payer pays a part (#642, D288) */ parts?: { paid: number, of: number } | null, /** Money back goes to each payer (#642) */ shared?: boolean, paymentsToRefund?: LatePay[] }
interface LatePay { id: string, reference: string, amountPesewas: number }

const props = defineProps<{ slug: string, code: string, canEdit: boolean, changes: Change[] }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const busy = ref('')
const confirming = ref<Change | null>(null)
const confirmingPay = ref<{ c: Change, p: LatePay } | null>(null)
const role = (r: Supplier['role']) => r === 'stay' ? 'one more night' : r === 'swap' ? 'the swap' : 'the stop on the next day'
const money = (c: Change) => c.differencePesewas > 0 ? `${staffCedis(c.differencePesewas)} more` : c.differencePesewas < 0 ? `${staffCedis(-c.differencePesewas)} less` : 'Same price'
const STATUS: Record<string, string> = { asked: 'Waiting for answers', held: 'Held: the guest pays', applied: 'Done', declined: 'A supplier said no', ended: 'Ended' }
const ENDED: Record<string, string> = { unpaid: 'not paid in time', full: 'the places went', day_started: 'the day came first', night_added: 'another change added the night', booking_ended: 'the booking ended' }
const when = (iso: string | null) => iso ? new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''

async function record(c: Change, s: Supplier, answer: 'yes' | 'no') {
  busy.value = `${c.id}-${s.organizationId}`
  try {
    await $fetch(`/api/host/${props.slug}/bookings/${props.code}/weather-changes/${c.id}/answer`, { method: 'POST', body: { answer, supplier: s.organizationId } })
    toast.add({ title: `${s.name}: ${answer}`, description: 'The guest is told by text and email.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not recorded', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
// Paystack gave no clear answer (#752, D318)
const MAY_HAVE_GONE = { title: 'It may have gone', description: 'Paystack didn\'t answer clearly about the refund. 82Brands is checking; don\'t send it again.', color: 'warning' as const }
async function sendRefund(c: Change) {
  busy.value = `refund-${c.id}`
  try {
    const r = await $fetch<{ refundsUnclear: string[] }>(`/api/host/${props.slug}/bookings/${props.code}/weather-changes/${c.id}/refund`, { method: 'POST', body: { confirm: true } })
    if (r.refundsUnclear.length) toast.add(MAY_HAVE_GONE)
    else toast.add({ title: `${staffCedis(goes(c))} sent back`, description: 'The guest is told it\'s on its way.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not sent', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = ''
    confirming.value = null
  }
}
async function refundPay(c: Change, p: LatePay) {
  busy.value = `pay-${p.id}`
  try {
    const r = await $fetch<{ refundsUnclear: string[] }>(`/api/host/${props.slug}/bookings/${props.code}/weather-changes/${c.id}/refund`, { method: 'POST', body: { confirm: true, paymentId: p.id } })
    if (r.refundsUnclear.length) toast.add(MAY_HAVE_GONE)
    else toast.add({ title: `${staffCedis(p.amountPesewas)} refunded`, description: p.reference, color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not refunded', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = ''
    confirmingPay.value = null
  }
}

/** What goes, which is more than what is owed when a part under GH₵1 is rounded up (#981, D390); what is owed when nothing can go */
const goes = (c: Change) => c.sends?.sendsPesewas || c.backPesewas
function smallWords(c: Change) {
  const byHand = c.sends?.byHandPesewas ?? 0
  const added = (c.sends?.sendsPesewas ?? 0) + byHand - c.backPesewas
  return [
    added > 0 ? ` ${staffCedis(c.backPesewas)} is owed; Paystack sends nothing under GH₵1, so each part smaller than that goes as GH₵1.` : '',
    byHand ? ` ${staffCedis(byHand)} is too small for Paystack: 82Brands pays it by mobile money.` : ''
  ].join('')
}
</script>

<template>
  <UCard v-if="changes.length" :ui="{ body: 'p-0 sm:p-0' }">
    <template #header>
      <h2 class="font-semibold text-highlighted">Weather changes</h2>
    </template>
    <ul class="divide-y divide-default">
      <li v-for="c in changes" :key="c.id" class="space-y-2 px-4 py-3">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">{{ c.words }}</p>
            <p class="text-sm text-muted">Asked {{ when(c.askedAt) }} · {{ money(c) }}</p>
          </div>
          <UBadge :color="c.status === 'held' || c.status === 'asked' ? 'warning' : 'neutral'" variant="subtle">{{ STATUS[c.status] ?? c.status }}{{ c.endedReason ? ` (${ENDED[c.endedReason] ?? c.endedReason})` : '' }}</UBadge>
        </div>
        <ul class="space-y-1">
          <li v-for="s in c.suppliers" :key="s.organizationId + s.role" class="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>{{ s.name }} · {{ role(s.role) }}: <b>{{ s.answer ? `${s.answer}${s.by === 'staff' ? ' (recorded)' : ''}` : 'waiting' }}</b></span>
            <span v-if="canEdit && c.status === 'asked' && !s.answer" class="flex gap-2">
              <UButton size="xs" icon="i-lucide-check" label="Yes" variant="soft" :loading="busy === `${c.id}-${s.organizationId}`" :disabled="!!busy" @click="record(c, s, 'yes')" />
              <UButton size="xs" icon="i-lucide-x" label="No" color="neutral" variant="soft" :disabled="!!busy" @click="record(c, s, 'no')" />
            </span>
          </li>
        </ul>
        <p v-if="c.status === 'asked' && canEdit" class="text-xs text-muted">Partners with a login answer on their Home. For one without, or your own stop or stay, call and record the answer. Nothing is held or charged until every yes.</p>
        <p v-if="c.status === 'held'" class="text-sm text-warning">{{ c.parts ? `The group pays ${staffCedis(c.payPesewas)} in parts by ${when(c.holdUntil)}: ${c.parts.paid} of ${c.parts.of} in. If one is missing, it ends, the places go back and every part is refunded by itself.` : `The guest pays ${staffCedis(c.payPesewas)} by ${when(c.holdUntil)}, or it ends and the places go back.` }}</p>
        <div v-if="c.status === 'applied' && c.backPesewas > 0" class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{{ c.refundSentAt ? `${staffCedis(c.backPesewas)} sent back ${when(c.refundSentAt)}` : `${staffCedis(c.backPesewas)} to send back ${c.shared ? 'to the group, to each payer their own' : 'to the guest'}, by the terms` }}</span>
          <UButton v-if="canEdit && !c.refundSentAt" size="sm" icon="i-lucide-undo-2" :label="`Send ${staffCedis(goes(c))}`" :disabled="!!busy" @click="confirming = c" />
        </div>
        <div v-for="p in c.paymentsToRefund ?? []" :key="p.id" class="flex flex-wrap items-center justify-between gap-2 text-sm" data-late-payment>
          <span class="text-warning">{{ staffCedis(p.amountPesewas) }} paid ({{ p.reference }}) bought nothing: refund it in full</span>
          <UButton v-if="canEdit" size="sm" icon="i-lucide-undo-2" :label="`Refund ${staffCedis(p.amountPesewas)}`" :disabled="!!busy" @click="confirmingPay = { c, p }" />
        </div>
      </li>
    </ul>
    <UModal :open="!!confirmingPay" title="Refund this payment?" :description="confirmingPay ? `${staffCedis(confirmingPay.p.amountPesewas)} goes back to how the guest paid. It can't be undone. Needs two-step sign-in.` : ''" @update:open="v => { if (!v) confirmingPay = null }">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Not now" @click="confirmingPay = null" />
          <UButton v-if="confirmingPay" color="error" :label="`Refund ${staffCedis(confirmingPay.p.amountPesewas)}`" :loading="busy === `pay-${confirmingPay.p.id}`" @click="refundPay(confirmingPay.c, confirmingPay.p)" />
        </div>
      </template>
    </UModal>
    <UModal :open="!!confirming" title="Send the refund?" :description="confirming ? `${staffCedis(goes(confirming))} goes back to how ${confirming.shared ? 'each of them' : 'the guest'} paid.${smallWords(confirming)} It can't be undone. Needs two-step sign-in.` : ''" @update:open="v => { if (!v) confirming = null }">
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="Not now" @click="confirming = null" />
          <UButton v-if="confirming" color="error" :label="`Send ${staffCedis(goes(confirming))}`" :loading="busy === `refund-${confirming.id}`" @click="sendRefund(confirming)" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
