<script setup lang="ts">
/**
 * The quote builder (#45, D104, over #39's quote route): a price for every
 * stop, starting from the last quote or the catalogue's price for the units;
 * the quote's last day; a note the guest reads. The total, deposit and
 * balance date shown here are a preview: the server works them out from the
 * booking's policy (Team quote: 50%, the balance 7 days before; inside that
 * window the whole total).
 *
 * Stops can be added from the host's published catalogue and taken off
 * before saving (#376, D144). They change only when the quote is saved: the
 * server lays out an added stop for the group like a guest's, and records
 * each change in the history. A new stop has no earlier price, so its first
 * price needs no reason.
 */
import { defaultValidUntil, quotePrefill, quoteRows, staffCedis, type StaffQuoteLine, fetchProblem } from '../../shared/utils/staff'

const props = defineProps<{
  slug: string
  code: string
  status: string
  date: string
  nights: number | null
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

// Stops taken off and added in this quote (#376, D144); nothing changes until it's saved
const removed = ref<string[]>([])
interface Added { product: string, label: string, day: number, hint: string | null }
const added = ref<Added[]>([])
interface Product { slug: string, name: string, status: string, priceBasis: string | null, guestPricePesewas: number | null, priceFrom?: boolean, supplierName: string }
const catalogue = ref<Product[] | null>(null)
const picking = ref(false)
const pick = ref<string | undefined>()
const pickDay = ref(0)
const BASIS: Record<string, string> = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }
const choices = computed(() => (catalogue.value ?? [])
  .filter(p => p.status === 'published' && !added.value.some(a => a.product === p.slug) && (!props.lines.some(l => l.product === p.slug) || removed.value.includes(p.slug)))
  .map(p => ({ label: p.name, value: p.slug, description: p.supplierName })))
const days = computed(() => Array.from({ length: (props.nights ?? 0) + 1 }, (_, d) => ({ label: d === 0 ? `Day 1, ${props.date}` : `Day ${d + 1}`, value: d })))
async function openPicker() {
  picking.value = true
  if (catalogue.value) return
  try {
    catalogue.value = (await $fetch<{ products: Product[] }>(`/api/host/${props.slug}/products`)).products
  }
  catch (e) {
    picking.value = false
    toast.add({ title: 'Could not load the catalogue', description: fetchProblem(e).message, color: 'error' })
  }
}
function addStop() {
  const p = catalogue.value?.find(x => x.slug === pick.value)
  if (!p) return
  added.value.push({ product: p.slug, label: p.name, day: pickDay.value, hint: p.guestPricePesewas != null && p.priceBasis ? `${p.priceFrom ? 'from ' : ''}${staffCedis(p.guestPricePesewas)} ${BASIS[p.priceBasis] ?? ''}${p.priceFrom ? '; weekend and peak nights cost more' : ''}`.trim() : null })
  prices[p.slug] = null
  pick.value = undefined
  picking.value = false
}
function dropAdded(product: string) {
  added.value = added.value.filter(a => a.product !== product)
  delete prices[product]
}
const toggleRemove = (product: string) => {
  removed.value = removed.value.includes(product) ? removed.value.filter(p => p !== product) : [...removed.value, product]
}
// One row a stop: an airport pick-up's arrivals are priced together (#540)
const rows = computed(() => quoteRows(props.lines))
const kept = computed(() => rows.value.filter(l => !removed.value.includes(l.product)))
// The stops the quote prices: the ones kept, then the ones added
const priced = computed(() => [...kept.value.map(l => ({ product: l.product, label: l.label })), ...added.value.map(a => ({ product: a.product, label: a.label }))])

const pesewas = computed(() => Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, v == null || Number.isNaN(v) ? null : Math.round(v * 100)])))
const missing = computed(() => priced.value.filter(l => pesewas.value[l.product] == null).map(l => l.label))
const isAdded = (product: string) => added.value.some(a => a.product === product)
const changed = (product: string) => !isAdded(product) && start[product] != null && pesewas.value[product] != null && pesewas.value[product] !== start[product]
const unexplained = computed(() => kept.value.filter(l => changed(l.product) && (reasons[l.product] ?? '').trim().length < 3).map(l => l.label))
const total = computed(() => priced.value.reduce<number>((n, l) => n + (pesewas.value[l.product] ?? 0), 0))
// Preview only: the same split the server makes (D57), from the booking's own policy
const split = computed(() => props.policy
  ? splitPayment(total.value, { date: props.date, depositPercent: props.policy.depositPercent, balanceDaysBefore: props.policy.balanceDaysBefore, today })
  : null)

async function send() {
  if (!priced.value.length) {
    toast.add({ title: 'Keep at least one stop', description: 'To drop the whole day, cancel the booking instead.', color: 'warning' })
    return
  }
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
      body: {
        lines: priced.value.map(l => ({ product: l.product, amountPesewas: pesewas.value[l.product], ...(changed(l.product) ? { reason: reasons[l.product]?.trim() } : {}) })),
        validUntil: validUntil.value,
        note: note.value.trim() || undefined,
        ...(added.value.length ? { add: added.value.map(a => ({ product: a.product, day: a.day })) } : {}),
        ...(removed.value.length ? { remove: removed.value } : {})
      }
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
      <div v-for="l in rows" :key="l.product" class="grid grid-cols-[1fr_9rem_auto] items-center gap-3">
        <label :for="`price-${l.product}`" class="text-sm" :class="{ 'text-muted line-through': removed.includes(l.product) }">
          {{ l.label }}<template v-if="l.arrivals > 1"> ({{ l.arrivals }} flights)</template>
          <span v-if="l.units" class="text-muted"> · {{ nightRateWords(l.nightRates, staffCedis) ?? `${l.units} × ${l.unitPricePesewas != null ? staffCedis(l.unitPricePesewas) : 'no price yet'}` }}</span>
        </label>
        <span v-if="removed.includes(l.product)" class="text-sm text-muted">Comes off when saved</span>
        <UInputNumber v-else :id="`price-${l.product}`" v-model="prices[l.product]" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="GH₵" />
        <UButton
          :icon="removed.includes(l.product) ? 'i-lucide-undo-2' : 'i-lucide-trash-2'"
          :aria-label="removed.includes(l.product) ? `Keep ${l.label}` : `Take off ${l.label}`"
          color="neutral"
          variant="ghost"
          size="sm"
          @click="toggleRemove(l.product)"
        />
        <UFormField v-if="!removed.includes(l.product) && changed(l.product)" :label="`Why ${staffCedis(pesewas[l.product])}, not ${staffCedis(start[l.product])}?`" class="col-span-3" required>
          <UInput v-model="reasons[l.product]" :maxlength="200" placeholder="For example: the boat operator raised the group rate" class="w-full" />
        </UFormField>
      </div>
      <div v-for="a in added" :key="a.product" class="grid grid-cols-[1fr_9rem_auto] items-center gap-3">
        <label :for="`price-${a.product}`" class="text-sm">
          {{ a.label }} <UBadge color="primary" variant="subtle" size="sm">New</UBadge>
          <span class="text-muted">{{ nights ? ` · day ${a.day + 1}` : '' }}{{ a.hint ? ` · catalogue ${a.hint}` : '' }}</span>
        </label>
        <UInputNumber :id="`price-${a.product}`" v-model="prices[a.product]" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="GH₵" />
        <UButton icon="i-lucide-x" :aria-label="`Don't add ${a.label}`" color="neutral" variant="ghost" size="sm" @click="dropAdded(a.product)" />
      </div>
      <div v-if="picking" class="grid gap-2 rounded-md border border-default p-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end">
        <UFormField label="Stop from your catalogue">
          <USelectMenu v-model="pick" :items="choices" value-key="value" :loading="!catalogue" placeholder="Pick a published stop" class="w-full" />
        </UFormField>
        <UFormField v-if="nights" label="Day">
          <USelect v-model="pickDay" :items="days" class="w-full" />
        </UFormField>
        <div class="flex gap-2">
          <UButton label="Add" :disabled="!pick" @click="addStop" />
          <UButton label="Close" color="neutral" variant="ghost" @click="picking = false" />
        </div>
        <p v-if="catalogue && !choices.length" class="text-sm text-muted sm:col-span-3">Every published stop in your catalogue is already on this booking.</p>
      </div>
      <UButton v-else icon="i-lucide-plus" label="Add a stop" color="neutral" variant="outline" size="sm" @click="openPicker" />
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
        <span v-if="added.length || removed.length" class="text-sm text-muted">Stops change only when you save.</span>
      </div>
    </div>
  </UCard>
</template>
