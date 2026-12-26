<script setup lang="ts">
/**
 * Change a booking's date (#377, D145): pick the new day, see what the
 * server works out (the new total, what's paid and left, the balance date,
 * each stop's new date), say why, and move it. Places, prices and the
 * balance date all come from the server; nothing is charged or refunded.
 */
import { staffCedis, fetchProblem } from '../../shared/utils/staff'

const props = defineProps<{ slug: string, code: string, date: string, staffPriced: boolean }>()
const open = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{ done: [] }>()
const toast = useToast()

interface Preview { from: string, to: string, totalBeforePesewas: number | null, totalPesewas: number | null, changePesewas: number, paidPesewas: number, leftPesewas: number | null, depositPesewas: number | null, balanceDueDate: string | null, quoteValidUntil: string | null, status: string, priceKept: boolean, needsPartners: boolean, stops: Array<{ label: string, from: string, to: string }>, counts?: Array<{ label: string, from: string, to: string }>, partnerPay?: Array<{ label: string, fromPesewas: number, toPesewas: number }>, flights?: string[] }

const today = new Date().toISOString().slice(0, 10)
const to = ref('')
const keepPrice = ref(false)
const reason = ref('')
const partnersAgreed = ref(false)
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
  preview.value = null
  problem.value = null
})

watch([to, keepPrice], async () => {
  preview.value = null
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
})

const ready = computed(() => !!preview.value && reason.value.trim().length >= 3 && (!preview.value.needsPartners || partnersAgreed.value))

async function save() {
  if (!ready.value) return
  saving.value = true
  try {
    await $fetch(`/api/host/${props.slug}/bookings/${props.code}/move`, { method: 'POST', body: { date: to.value, reason: reason.value.trim(), keepPrice: keepPrice.value || undefined, partnersAgreed: partnersAgreed.value || undefined } })
    toast.add({ title: `Moved to ${to.value}`, description: 'Tell the guest: WhatsApp them or send their link. Their page already shows the new day.', color: 'success' })
    open.value = false
    emit('done')
  }
  catch (e) {
    toast.add({ title: 'Not moved', description: fetchProblem(e).message, color: 'error' })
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
          <ul class="border-t border-default pt-2 text-xs text-muted">
            <li v-for="s in preview.stops" :key="s.label">{{ s.label }}: {{ s.from }} → {{ s.to }}</li>
          </ul>
          <p v-for="(c, i) in preview.counts" :key="`count:${i}`" class="text-sm">
            <b>{{ c.label }} now takes {{ c.to }}, not {{ c.from }}.</b>
            {{ preview.priceKept ? `The price stays, so ${c.from} stays booked: check that's enough, or cancel and book again.` : 'The new number is booked and in the total. Agree it with whoever runs it.' }}
          </p>
          <p v-for="(p, i) in preview.partnerPay" :key="`pay:${i}`" class="text-sm"><b>{{ p.label }}: the partner is paid {{ staffCedis(p.toPesewas) }}, not {{ staffCedis(p.fromPesewas) }}.</b></p>
          <p v-if="preview.flights?.length" class="text-sm">
            <b>Check the flights for the new day.</b> The booking keeps {{ preview.flights.length === 1 ? 'this one' : 'these' }} as {{ preview.flights.length === 1 ? 'it is' : 'they are' }}: {{ preview.flights.join('; ') }}. If one changes, cancel and book again, or tell the driver.
          </p>
        </div>
        <UFormField v-if="preview" label="Why the day changes" help="Kept in the booking's history: no phone numbers or card details" required>
          <UInput v-model="reason" :maxlength="200" placeholder="For example: the guest's flight moved" class="w-full" />
        </UFormField>
        <UCheckbox v-if="preview?.needsPartners" v-model="partnersAgreed" label="I've agreed the new day with every partner on this booking" />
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
