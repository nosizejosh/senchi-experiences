<script setup lang="ts">
/**
 * The quote builder (#45, D104, over #39's quote route): a price for every
 * stop, starting from the last quote or the catalogue's price for the units;
 * the quote's last day; a note the guest reads. The total, deposit and
 * balance date shown here are a preview: the server works them out from the
 * booking's policy (Team quote: 50%, the balance 7 days before; inside that
 * window the whole total).
 */
import { defaultValidUntil, quotePrefill, staffCedis, type StaffQuoteLine, fetchProblem } from '../../shared/utils/staff'

const props = defineProps<{
  slug: string
  code: string
  status: string
  date: string
  lines: StaffQuoteLine[]
  quoteValidUntil: string | null
  quoteNote: string | null
  policy: { name: string, depositPercent: number, balanceDaysBefore: number | null } | null
}>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()

const today = new Date().toISOString().slice(0, 10)
const start = quotePrefill(props.lines)
const prices = reactive<Record<string, number | null>>(Object.fromEntries(Object.entries(start).map(([k, v]) => [k, v == null ? null : v / 100])))
const validUntil = ref(props.quoteValidUntil && props.quoteValidUntil >= today ? props.quoteValidUntil : defaultValidUntil(props.date, today))
const note = ref(props.quoteNote ?? '')
const saving = ref(false)
// A price that differs from where it started (the last quote or the catalogue) needs a reason (D104)
const reasons = reactive<Record<string, string>>({})

const pesewas = computed(() => Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, v == null || Number.isNaN(v) ? null : Math.round(v * 100)])))
const missing = computed(() => props.lines.filter(l => pesewas.value[l.product] == null).map(l => l.label))
const changed = (product: string) => start[product] != null && pesewas.value[product] != null && pesewas.value[product] !== start[product]
const unexplained = computed(() => props.lines.filter(l => changed(l.product) && (reasons[l.product] ?? '').trim().length < 3).map(l => l.label))
const total = computed(() => Object.values(pesewas.value).reduce<number>((n, v) => n + (v ?? 0), 0))
// Preview only: the same split the server makes (D57), from the booking's own policy
const split = computed(() => props.policy
  ? splitPayment(total.value, { date: props.date, depositPercent: props.policy.depositPercent, balanceDaysBefore: props.policy.balanceDaysBefore, today })
  : null)

async function send() {
  if (missing.value.length) {
    toast.add({ title: 'Price every stop', description: `Still to price: ${missing.value.join(', ')}. Use 0 for a stop that's included.`, color: 'warning' })
    return
  }
  if (unexplained.value.length) {
    toast.add({ title: 'Say why the price changed', description: `Add a reason for ${unexplained.value.join(', ')}.`, color: 'warning' })
    return
  }
  saving.value = true
  try {
    const r = await $fetch<{ result: string }>(`/api/host/${props.slug}/bookings/${props.code}/quote`, {
      method: 'POST',
      body: { lines: props.lines.map(l => ({ product: l.product, amountPesewas: pesewas.value[l.product], ...(changed(l.product) ? { reason: reasons[l.product]?.trim() } : {}) })), validUntil: validUntil.value, note: note.value.trim() || undefined }
    })
    // Saving reaches no one: the guest only sees it from their link (WhatsApp or Copy their link)
    toast.add({ title: r.result === 'quote updated' ? 'Quote updated' : 'Quote saved', description: 'The guest sees it from their link: send it on WhatsApp or copy it.', color: 'success' })
    emit('saved')
  }
  catch (e) {
    toast.add({ title: 'Quote not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="font-semibold text-highlighted">{{ status === 'quoted' ? 'Change the quote' : 'Build the quote' }}</h2>
        <span v-if="policy" class="text-sm text-muted">{{ policy.name }}: {{ policy.depositPercent }}% deposit{{ policy.balanceDaysBefore != null ? `, the rest ${policy.balanceDaysBefore} days before` : '' }}</span>
      </div>
    </template>
    <div class="space-y-3">
      <div v-for="l in lines" :key="l.product" class="grid grid-cols-[1fr_9rem] items-center gap-3">
        <label :for="`price-${l.product}`" class="text-sm">
          {{ l.label }}
          <span v-if="l.units" class="text-muted"> · {{ l.units }} × {{ l.unitPricePesewas != null ? staffCedis(l.unitPricePesewas) : 'no price yet' }}</span>
        </label>
        <UInputNumber :id="`price-${l.product}`" v-model="prices[l.product]" :min="0" :step="10" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="GH₵" />
        <UFormField v-if="changed(l.product)" :label="`Why ${staffCedis(pesewas[l.product])}, not ${staffCedis(start[l.product])}?`" class="col-span-2" required>
          <UInput v-model="reasons[l.product]" :maxlength="200" placeholder="For example: the boat operator raised the group rate" class="w-full" />
        </UFormField>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="Pay by" help="The quote ends after this day; never after the trip">
          <UInput v-model="validUntil" type="date" :min="today" :max="date" class="w-full" />
        </UFormField>
        <div class="rounded-md bg-elevated p-3 text-sm" aria-live="polite">
          <p v-if="missing.length" class="text-muted">
            Price every stop to see the total and the deposit. Use 0 for a stop that's included.
          </p>
          <p v-else class="font-medium text-highlighted">Total {{ staffCedis(total) }}</p>
          <p v-if="!missing.length && split?.depositPesewas != null" class="text-muted">
            {{ split.balancePesewas ? `Deposit ${staffCedis(split.depositPesewas)}, then ${staffCedis(split.balancePesewas)} by ${split.balanceDueDate}` : `Paid in full now: ${staffCedis(split.depositPesewas)}` }}
          </p>
        </div>
      </div>
      <UFormField label="Note for the guest" help="What's included, timings, what to bring. The guest reads it with the quote.">
        <UTextarea v-model="note" :rows="3" :maxlength="1000" class="w-full" />
      </UFormField>
      <div class="flex flex-wrap items-center gap-3">
        <UButton :label="status === 'quoted' ? 'Save changes' : 'Save the quote'" icon="i-lucide-file-signature" :loading="saving" @click="send" />
        <span v-if="missing.length" class="text-sm text-muted">To price: {{ missing.join(', ') }}</span>
      </div>
    </div>
  </UCard>
</template>
