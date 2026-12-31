<script setup lang="ts">
/**
 * Cancel a booking from its page (#45, over #323's routes, D84): pick why,
 * see what is kept and refunded from which payments, then confirm. The
 * server checks the refund hasn't changed since the preview and needs
 * two-step sign-in; owners and admins only.
 */
import { STATUS_LABEL, staffCedis, fetchProblem } from '../../shared/utils/staff'

const props = defineProps<{ slug: string, code: string }>()
const emit = defineEmits<{ done: [] }>()
const open = defineModel<boolean>('open', { default: false })
const toast = useToast()

interface Plan { status: string, /** Its hunt moved to another day: everything goes back until then (#1114, D517) */ promisedUntil: string | null, cancellable: boolean, daysBefore: number, termsApply: boolean, keptPesewas: number, refundPesewas: number, /** What goes back through Paystack: the refund, with a small one rounded up (#981, D390) */ sendsPesewas: number, /** Of it, owed back before the cancellation (#924) */ owedAlreadyPesewas: number, perPayment: Array<{ reference: string, amountPesewas: number, roundedUpPesewas: number, /** Under what Paystack sends: a person pays it */ tooSmall: boolean }>, /** On credit (#632, D287): the charge, who settles it, and what transfers go back */ credit?: { mode: 'by_hand' | 'invoice', chargePesewas: number, leftPesewas: number, backPesewas: number, dueOn: string | null } | null }
const why = ref<'guest' | 'full_refund'>('guest')
const plan = ref<Plan | null>(null)
const problem = ref<string | null>(null)
const loading = ref(false)
const cancelling = ref(false)
// A full refund sets the terms aside: say why, for the history (D104)
const reason = ref('')
/** The app settles it: the refund and the charge are its own words, below */
const invoiced = computed(() => plan.value?.credit?.mode === 'invoice' ? plan.value.credit : null)
const needsReason = computed(() => why.value === 'full_refund' && reason.value.trim().length < 3)

async function preview() {
  loading.value = true
  problem.value = null
  try {
    plan.value = await $fetch<Plan>(`/api/host/${props.slug}/bookings/${props.code}/cancel`, { query: { why: why.value } })
  }
  catch (e) {
    plan.value = null
    problem.value = fetchProblem(e).message
  }
  finally {
    loading.value = false
  }
}
watch([open, why], ([o]) => { if (o) preview() })

async function confirm() {
  if (!plan.value) return
  cancelling.value = true
  try {
    const r = await $fetch<{ refundsUnclear: string[] }>(`/api/host/${props.slug}/bookings/${props.code}/cancel`, { method: 'POST', body: { why: why.value, expectRefundPesewas: plan.value.refundPesewas, expectChargePesewas: invoiced.value?.chargePesewas, reason: why.value === 'full_refund' ? reason.value.trim() : undefined } })
    toast.add({ title: 'Booking cancelled', description: r.refundsUnclear.length ? 'Paystack didn\'t answer clearly about the refund, so it may have gone. 82Brands is checking; don\'t send it again.' : plan.value.sendsPesewas ? `${staffCedis(plan.value.sendsPesewas)} is going back to the guest.` : plan.value.refundPesewas ? `${staffCedis(plan.value.refundPesewas)} is too small for Paystack, so 82Brands pays it by mobile money.` : invoiced.value?.chargePesewas ? `The charge, ${staffCedis(invoiced.value.chargePesewas)}, is invoiced to the company.` : 'Nothing to refund.', color: r.refundsUnclear.length ? 'warning' : 'success' })
    open.value = false
    emit('done')
  }
  catch (e) {
    const msg = fetchProblem(e).message
    toast.add({ title: 'Not cancelled', description: fetchProblem(e).status === 409 ? `${msg} The amounts changed: look again.` : msg, color: 'error' })
    if (fetchProblem(e).status === 409) preview()
  }
  finally {
    cancelling.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Cancel this booking" :description="`Booking ${code}`">
    <template #body>
      <div class="space-y-4">
        <URadioGroup
          v-model="why"
          :items="[
            { label: 'The guest asked to cancel', description: 'The terms apply: what they keep depends on how close the day is', value: 'guest' },
            { label: 'Full refund', description: 'Everything paid goes back, for example when a partner or the weather stops the day', value: 'full_refund' }
          ]"
        />
        <UFormField v-if="why === 'full_refund'" label="Why does everything go back?" help="Kept in the booking's history" required>
          <UInput v-model="reason" :maxlength="200" placeholder="For example: the boat operator cancelled for the weather" class="w-full" />
        </UFormField>
        <UAlert v-if="problem" color="error" variant="subtle" :description="problem" />
        <div v-else-if="plan" class="rounded-md bg-elevated p-3 text-sm">
          <p v-if="!plan.cancellable" class="text-error">This booking can't be cancelled: it's {{ (STATUS_LABEL[plan.status]?.label ?? plan.status).toLowerCase() }}.</p>
          <template v-else>
            <template v-if="invoiced">
              <p class="font-medium text-highlighted">{{ invoiced.chargePesewas ? `The company is charged ${staffCedis(invoiced.chargePesewas)}` : 'Nothing is charged' }}</p>
              <p v-if="invoiced.chargePesewas">A new invoice replaces the one for the trip{{ invoiced.leftPesewas ? `: ${staffCedis(invoiced.leftPesewas)} left to pay by ${invoiced.dueOn}` : ', paid from what is in' }}.</p>
              <p v-else>The trip's invoice becomes void.</p>
              <p v-if="plan.sendsPesewas">{{ staffCedis(plan.sendsPesewas) }} goes back through Paystack.</p>
              <p v-if="invoiced.backPesewas">{{ staffCedis(invoiced.backPesewas) }} of its bank transfers is to be paid back from 82Brands' account.</p>
            </template>
            <p v-else class="font-medium text-highlighted">Refund {{ staffCedis(plan.sendsPesewas || plan.refundPesewas) }} · kept {{ staffCedis(plan.keptPesewas) }}</p>
            <p class="text-muted">{{ plan.daysBefore === 0 ? 'The trip is today' : `${plan.daysBefore} ${plan.daysBefore === 1 ? 'day' : 'days'} before the trip` }}{{ plan.termsApply ? '; the cancellation terms apply' : '; everything paid goes back' }}.</p>
            <p v-if="plan.promisedUntil" class="mt-2">Its hunt moved to another day, and the guest was promised all their money back if that doesn't suit them, until {{ formatDate(new Date(plan.promisedUntil), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) }}. The terms don't apply.</p>
            <p v-if="plan.credit?.mode === 'by_hand' && (plan.credit.chargePesewas || plan.credit.backPesewas)" class="mt-2">On credit, settled by hand: the terms keep {{ staffCedis(plan.credit.chargePesewas) }}. {{ plan.credit.leftPesewas ? `Finance invoices the ${staffCedis(plan.credit.leftPesewas)} not paid yet.` : plan.credit.backPesewas ? `Finance pays ${staffCedis(plan.credit.backPesewas)} back by bank.` : 'What is in covers it.' }}</p>
            <p v-if="plan.owedAlreadyPesewas" class="mt-2">{{ staffCedis(plan.owedAlreadyPesewas) }} of the refund was owed back already, for something ordered in the flat or a cheaper weather change, so the terms keep none of it.</p>
            <ul v-if="plan.perPayment.length" class="mt-2 list-disc pl-5 text-muted">
              <li v-for="p in plan.perPayment" :key="p.reference">
                <template v-if="p.tooSmall">{{ staffCedis(p.amountPesewas) }} on {{ p.reference }} can't go: Paystack sends nothing under GH₵1. 82Brands pays it by mobile money.</template>
                <template v-else>{{ staffCedis(p.amountPesewas + p.roundedUpPesewas) }} back on {{ p.reference }}{{ p.roundedUpPesewas ? ` (${staffCedis(p.amountPesewas)}, rounded up: Paystack sends nothing under GH₵1)` : '' }}</template>
              </li>
            </ul>
          </template>
        </div>
        <p v-else-if="loading" class="text-sm text-muted">Working it out…</p>
        <p class="text-xs text-muted">Cancelling needs two-step sign-in. Refunds go back through Paystack and can't be undone.</p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Keep the booking" color="neutral" variant="ghost" @click="open = false" />
        <UButton label="Cancel the booking" color="error" :disabled="!plan?.cancellable || needsReason" :loading="cancelling" @click="confirm" />
      </div>
    </template>
  </UModal>
</template>
