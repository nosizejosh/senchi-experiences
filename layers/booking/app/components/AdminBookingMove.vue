<script setup lang="ts">
/**
 * Change a booking's date (#377, D145, D366): pick the new day, see what the
 * server works out (the new total, what's paid and left, the balance date,
 * each stop's new date), say why, and move it. Places, prices and the
 * balance date all come from the server. Nothing is charged; what the guest
 * ordered in the flat moves too, or is refunded as the box says (#793).
 */
import { staffCedis, fetchProblem } from '../../shared/utils/staff'

const props = defineProps<{ slug: string, code: string, date: string, staffPriced: boolean }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ done: [] }>()
const toast = useToast()

interface Preview { /** Refunded for a cheaper day, coming off the price now (#1062) */ priceOffPesewas?: number, /** Paid in shares: whose changes (#965) */ shares?: Array<{ number: number, name: string, organiser: boolean, changePesewas: number }>, from: string, to: string, totalBeforePesewas: number | null, totalPesewas: number | null, changePesewas: number, paidPesewas: number, leftPesewas: number | null, depositPesewas: number | null, balanceDueDate: string | null, quoteValidUntil: string | null, status: string, priceKept: boolean, needsPartners: boolean, stops: Array<{ label: string, from: string, to: string }>, counts?: Array<{ label: string, from: string, to: string }>, partnerPay?: Array<{ label: string, fromPesewas: number, toPesewas: number }>, flights?: string[], /** The organiser's place has no room on the new day (#1334) */ reward?: { kind: 'short' | 'lost', shortPesewas?: number | null, key: string } | null, orders?: { going: Array<{ label: string, from: string, to: string, time: string }>, off: Array<{ id: string, label: string, date: string, time: string, amountPesewas: number }> } }

const today = new Date().toISOString().slice(0, 10)
const to = ref('')
const keepPrice = ref(false)
const reason = ref('')
const partnersAgreed = ref(false)
const rewardAgreed = ref(false)
const preview = ref<Preview | null>(null)
const problem = ref<string | null>(null)
const loading = ref(false)
const saving = ref(false)

watch(open, (v) => {
  if (!v) return
  to.value = ''
  keepPrice.value = false
  reason.value = ''
  partnersAgreed.value = false
  rewardAgreed.value = false
  preview.value = null
  problem.value = null
})

watch([to, keepPrice], look)
async function look() {
  preview.value = null
  rewardAgreed.value = false
  problem.value = null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(to.value)) return
  loading.value = true
  try {
    preview.value = await $fetch<Preview>(`/api/host/${props.slug}/bookings/${props.code}/move`, { query: { date: to.value, keepPrice: keepPrice.value ? 'true' : undefined } })
  }
  catch (e) {
    problem.value = fetchProblem(e).message
  }
  finally {
    loading.value = false
  }
}

const off = computed(() => preview.value?.orders?.off ?? [])
const goingBack = computed(() => off.value.reduce((n, i) => n + i.amountPesewas, 0))
const ready = computed(() => !!preview.value && reason.value.trim().length >= 3 && (!preview.value.needsPartners || partnersAgreed.value) && (!preview.value.reward || rewardAgreed.value))

/** What became of the money for orders that couldn't move (D312) */
const REFUNDS = { none: '', sent: 'The refund for the cancelled orders is on its way. ', owed: 'The cancelled orders are still to refund: an owner or admin with two-step sign-in sends it from Today. ', unclear: 'Paystack gave no clear answer to a refund. 82Brands is checking; don\'t send it again. ' }

async function save() {
  if (!ready.value) return
  saving.value = true
  try {
    const r = await $fetch<{ refunds: 'none' | 'sent' | 'owed' | 'unclear' }>(`/api/host/${props.slug}/bookings/${props.code}/move`, { method: 'POST', body: { date: to.value, reason: reason.value.trim(), keepPrice: keepPrice.value || undefined, partnersAgreed: partnersAgreed.value || undefined, ordersOff: off.value.length ? off.value.map(i => i.id) : undefined, shares: preview.value?.shares?.length ? Object.fromEntries(preview.value.shares.map(s => [s.number, s.changePesewas])) : undefined, reward: preview.value?.reward?.key } })
    toast.add({ title: `Moved to ${to.value}`, description: `${REFUNDS[r.refunds]}Tell the guest: WhatsApp them or send their link. Their page already shows the new day.`, color: r.refunds === 'owed' || r.refunds === 'unclear' ? 'warning' : 'success' })
    open.value = false
    emit('done')
  }
  catch (e) {
    toast.add({ title: 'Not moved', description: fetchProblem(e).message, color: 'error' })
    // The guest's orders, the group's shares or the organiser's place changed meanwhile: the box says what would happen now
    const changed = (e as { data?: { data?: { orders?: boolean, shares?: boolean, reward?: boolean } } }).data?.data
    if (changed?.orders || changed?.shares || changed?.reward) await look()
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="`Change the date of ${code}`" :description="`Now ${date}. Every stop keeps its day of the trip.`">
    <template #body>
      <div class="space-y-4 text-sm">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="New first day">
            <UInput v-model="to" type="date" :min="today" class="w-full" />
          </UFormField>
          <UCheckbox v-if="!staffPriced" v-model="keepPrice" label="Keep today's price" description="Otherwise the catalogue's price for the new day" class="self-end" />
        </div>
        <p v-if="staffPriced" class="text-muted">You priced this booking, so its prices stay.</p>
        <p v-if="loading" class="text-muted">Working it out…</p>
        <UAlert v-if="problem" color="warning" variant="subtle" :title="problem" />
        <div v-if="preview" class="space-y-2 rounded-md bg-elevated p-3" aria-live="polite">
          <dl class="grid grid-cols-2 gap-y-1">
            <dt class="text-muted">Total</dt>
            <dd class="text-right tabular-nums">
              {{ staffCedis(preview.totalPesewas) }}
              <span v-if="preview.changePesewas" class="block text-xs text-muted">{{ preview.changePesewas > 0 ? 'up' : 'down' }} {{ staffCedis(Math.abs(preview.changePesewas)) }} from {{ staffCedis(preview.totalBeforePesewas) }}</span>
            </dd>
            <dt class="text-muted">Paid, stays paid</dt><dd class="text-right tabular-nums">{{ staffCedis(preview.paidPesewas) }}</dd>
            <dt class="font-medium">Left to pay</dt>
            <dd class="text-right font-medium tabular-nums">{{ staffCedis(preview.leftPesewas) }}<span v-if="preview.leftPesewas && preview.balanceDueDate && !['quoted', 'requested'].includes(preview.status)" class="block text-xs font-normal text-muted">balance by {{ preview.balanceDueDate }}</span></dd>
            <template v-if="preview.quoteValidUntil">
              <dt class="text-muted">Quote's last day to pay</dt><dd class="text-right">{{ preview.quoteValidUntil }}</dd>
            </template>
          </dl>
          <p v-if="preview.priceOffPesewas" class="text-xs text-muted">{{ staffCedis(preview.priceOffPesewas) }} refunded for a cheaper day comes off the price. If the trip later costs more, it is asked for again.</p>
          <ul class="border-t border-default pt-2 text-xs text-muted">
            <li v-for="s in preview.stops" :key="s.label">{{ s.label }}: {{ s.from }} → {{ s.to }}</li>
          </ul>
          <p v-for="(c, i) in preview.counts" :key="`count:${i}`" class="text-sm">
            <b>{{ c.label }} now takes {{ c.to }}, not {{ c.from }}.</b>
            {{ preview.priceKept ? `The price stays, so ${c.from} stays booked: check that's enough, or cancel and book again.` : 'The new number is booked and in the total. Agree it with whoever runs it.' }}
          </p>
          <div v-if="preview.orders?.going.length" class="text-sm">
            <b>Ordered in the flat, moves with the stay:</b>
            <ul class="text-xs text-muted">
              <li v-for="(o, i) in preview.orders.going" :key="`going:${i}`">{{ o.label }}{{ o.time ? `, ${o.time}` : '' }}: {{ o.from }} → {{ o.to }}</li>
            </ul>
          </div>
          <div v-if="off.length" class="text-sm">
            <b>Not offered on the new days, so cancelled and refunded, {{ staffCedis(goingBack) }}:</b>
            <ul class="text-xs text-muted">
              <li v-for="o in off" :key="o.id">{{ o.label }}, {{ o.date }}{{ o.time ? ` ${o.time}` : '' }}: {{ staffCedis(o.amountPesewas) }}</li>
            </ul>
          </div>
          <p v-for="(p, i) in preview.partnerPay" :key="`pay:${i}`" class="text-sm"><b>{{ p.label }}: the partner is paid {{ staffCedis(p.toPesewas) }}, not {{ staffCedis(p.fromPesewas) }}.</b></p>
          <div v-if="preview.shares?.length" class="text-sm">
            <b>The group pays in shares, so {{ preview.shares.length === 1 ? 'one changes' : 'these change' }}:</b>
            <ul class="text-xs text-muted">
              <li v-for="(s, i) in preview.shares" :key="`share:${i}`">{{ s.name }}{{ s.organiser ? ' (the organiser)' : '' }}: {{ s.changePesewas > 0 ? 'pays' : 'pays less, by' }} {{ staffCedis(Math.abs(s.changePesewas)) }}{{ s.changePesewas > 0 ? ' more' : '' }}</li>
            </ul>
            <p v-if="preview.shares.some(s => s.changePesewas > 0)" class="mt-1">Each sees it on the group's page and pays it there{{ preview.balanceDueDate ? `, by ${preview.balanceDueDate}` : '' }}. Tell them yourself{{ preview.balanceDueDate ? ': the app only reminds whoever still owes shortly before that day (System → Reminders)' : ': the app sends no reminder of its own, but the organiser can tap Remind' }}.</p>
          </div>
          <p v-if="preview.reward?.kind === 'short'" class="text-sm">
            <b>This trip has the organiser's reward off its price, and the new day has no room for it.</b>
            {{ preview.reward.shortPesewas == null ? 'A partner\'s rate for it isn\'t known, so nobody can say what is left.' : `Once the partners, the host, the taxes and Paystack are paid, 82Brands is ${staffCedis(preview.reward.shortPesewas)} short.` }}
            The reward stays if you move it. Keep today's price instead, or pick another day.
          </p>
          <p v-else-if="preview.reward" class="text-sm">
            <b>The plan promises the organiser a reward once enough people have paid, and the new day has no room for it.</b>
            If you move it, nobody gets one, and the plan says so. Keep today's price instead, or pick another day.
          </p>
          <p v-if="preview.flights?.length" class="text-sm">
            <b>Check the flights for the new day.</b> The booking keeps {{ preview.flights.length === 1 ? 'this one' : 'these' }} as {{ preview.flights.length === 1 ? 'it is' : 'they are' }}: {{ preview.flights.join('; ') }}. If one changes, cancel and book again, or tell the driver.
          </p>
        </div>
        <UFormField v-if="preview" label="Why the day changes" help="Kept in the booking's history: no phone numbers or card details" required>
          <UInput v-model="reason" :maxlength="200" placeholder="For example: the guest's flight moved" class="w-full" />
        </UFormField>
        <UCheckbox v-if="preview?.needsPartners" v-model="partnersAgreed" label="I've agreed the new day with every partner on this booking" />
        <UCheckbox v-if="preview?.reward" v-model="rewardAgreed" :label="preview.reward.kind === 'short' ? 'Move it, and 82Brands pays the rest' : 'Move it, and the organiser gets no reward'" />
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Keep the date" color="neutral" variant="ghost" @click="open = false" />
        <UButton :label="to ? `Move to ${to}` : 'Move'" icon="i-lucide-calendar-sync" :disabled="!ready" :loading="saving" @click="save" />
      </div>
    </template>
  </UModal>
</template>
