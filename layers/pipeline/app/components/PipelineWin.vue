<script setup lang="ts">
/**
 * A won company becomes a Company (#1095, D223, D439), in two steps: its
 * details at the host it buys from, then its rate card, which goes to the
 * host's own route with that route's checks (two-step sign-in, a reason, never
 * below what a product costs, D380). The card can wait: the lead's page asks
 * for it until there is one.
 */
import { lastCardDay } from '../../../booking/shared/utils/corporate'
import { COMPANY_DEFAULTS, type CompanyRules } from '../../../booking/shared/utils/companyRules'
import { fetchProblem, staffCedis } from '../../../booking/shared/utils/staff'

interface Product { id: string, name: string, priceBasis: string, status: string, guestPricePesewas: number | null, dearestPricePesewas: number | null, floorPesewas: number | null }
const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{ lead: { id: string, name: string, contactName: string | null, contactRole: string | null }, hosts: Array<{ slug: string, name: string }>, /** A Company already: only its card is missing */ company?: { id: string, hostSlug: string } | null }>()
const emit = defineEmits<{ saved: [], plain: [] }>()
const toast = useToast()
const BASIS: Record<string, string> = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }

const made = ref<{ id: string, hostSlug: string } | null>(null)
const f = reactive({ host: '', name: '', address: '', tin: '', billingEmail: '', notes: '' })
const exists = ref<{ id: string, message: string } | null>(null)
const busy = ref(false)
const problem = ref('')
const hostName = computed(() => props.hosts.find(h => h.slug === (made.value?.hostSlug ?? f.host))?.name ?? 'the host')
watch(open, async (o) => {
  if (!o) return
  Object.assign(f, { host: props.hosts.length === 1 ? props.hosts[0]!.slug : '', name: props.lead.name, address: '', tin: '', billingEmail: '', notes: props.lead.contactName ? `Contact: ${[props.lead.contactName, props.lead.contactRole].filter(Boolean).join(', ')}` : '' })
  exists.value = null
  problem.value = ''
  made.value = props.company ? { ...props.company } : null
  if (made.value) await loadCard()
}, { immediate: true })
watch(() => [f.name, f.host], () => { exists.value = null })

async function win(accountId?: string) {
  busy.value = true
  problem.value = ''
  try {
    const { host, ...company } = f
    const r = await $fetch<{ accountId: string, hostSlug: string }>(`/api/admin/pipeline/${props.lead.id}/company`, { method: 'POST', body: accountId ? { host, accountId } : { host, company } })
    made.value = { id: r.accountId, hostSlug: r.hostSlug }
    emit('saved')
    await loadCard()
  }
  catch (e) {
    const p = fetchProblem(e)
    const id = (e as { data?: { data?: { id?: string } } })?.data?.data?.id
    if (p.status === 409 && id) exists.value = { id, message: p.message }
    else problem.value = p.message
  }
  finally {
    busy.value = false
  }
}

// The rate card
const products = ref<Product[]>([])
const months = ref(COMPANY_DEFAULTS.cardMaxMonths)
const card = reactive<{ validFrom: string, validTo: string, note: string, reason: string, rows: Array<{ productId: string, cedis: number | null }> }>({ validFrom: '', validTo: '', note: '', reason: '', rows: [] })
const pick = ref<string>()
async function loadCard() {
  try {
    const d = await $fetch<{ products: Product[], bounds?: CompanyRules }>(`/api/host/${made.value!.hostSlug}/companies/${made.value!.id}`)
    products.value = d.products
    months.value = d.bounds?.cardMaxMonths ?? months.value
  }
  catch (e) {
    problem.value = fetchProblem(e).message
  }
  const from = new Date().toISOString().slice(0, 10)
  Object.assign(card, { validFrom: from, validTo: lastCardDay(from, months.value), note: '', reason: '', rows: [] })
}
const productOf = (id: string) => products.value.find(p => p.id === id)
const choices = computed(() => products.value.filter(p => !card.rows.some(r => r.productId === p.id)).map(p => ({ value: p.id, label: p.name, description: `${p.guestPricePesewas != null ? `${staffCedis(p.guestPricePesewas)} ${BASIS[p.priceBasis] ?? ''}` : 'no guest price yet'}${p.status === 'draft' ? ' · draft' : ''}` })))
watch(pick, (v) => {
  if (!v) return
  const start = productOf(v)?.dearestPricePesewas ?? productOf(v)?.guestPricePesewas
  card.rows.push({ productId: v, cedis: start != null ? start / 100 : null })
  // After the picker has the choice (#919)
  void nextTick(() => { pick.value = undefined })
})
const low = (r: { productId: string, cedis: number | null }) => r.cedis != null && productOf(r.productId)?.floorPesewas != null && Math.round(r.cedis * 100) < productOf(r.productId)!.floorPesewas!
const cardReady = computed(() => !!card.validFrom && !!card.validTo && card.rows.length > 0 && card.rows.every(r => r.cedis != null && r.cedis > 0 && !low(r)) && card.reason.trim().length >= 3)
async function saveCard() {
  busy.value = true
  problem.value = ''
  try {
    await $fetch(`/api/host/${made.value!.hostSlug}/companies/${made.value!.id}/cards`, { method: 'POST', body: { validFrom: card.validFrom, validTo: card.validTo, note: card.note || null, reason: card.reason.trim(), prices: card.rows.map(r => ({ productId: r.productId, unitPricePesewas: Math.round((r.cedis ?? 0) * 100) })) } })
    toast.add({ title: 'Rate card saved', description: 'It starts the quote on this company\'s bookings in its dates.', color: 'success' })
    open.value = false
    emit('saved')
  }
  catch (e) {
    problem.value = fetchProblem(e).message
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :title="made ? `${lead.name}: its rate card` : `${lead.name} is won`" :description="made ? `The prices agreed with it, up to ${months === 12 ? 'a year' : `${months} months`}. They start the quote on its bookings at ${hostName}.` : 'It becomes a Company of the host it buys from, with a rate card and invoices.'">
    <template #body>
      <p v-if="problem" role="alert" class="mb-3 text-sm text-error">{{ problem }}</p>
      <form v-if="!made" id="win-company" class="space-y-3" @submit.prevent="win()">
        <UFormField label="Buys from" name="host" required>
          <USelect v-model="f.host" :items="hosts.map(h => ({ value: h.slug, label: h.name }))" placeholder="Choose the host" class="w-full" />
        </UFormField>
        <UFormField label="Registered name" name="name" required help="As its invoices should name it">
          <UInput v-model="f.name" class="w-full" maxlength="120" />
        </UFormField>
        <UAlert v-if="exists" color="warning" variant="subtle" :title="exists.message" description="Link this lead to it, or change the name.">
          <template #actions>
            <UButton size="sm" label="Link to that company" :loading="busy" @click="win(exists.id)" />
          </template>
        </UAlert>
        <UFormField label="Address" name="address" help="For the invoice">
          <UTextarea v-model="f.address" :rows="2" class="w-full" maxlength="300" />
        </UFormField>
        <UFormField label="TIN" name="tin" help="P0012345678 or C0012345678">
          <UInput v-model="f.tin" class="w-full" maxlength="20" />
        </UFormField>
        <UFormField label="Billing email" name="billingEmail" help="Who invoices go to. Never printed on them">
          <UInput v-model="f.billingEmail" type="email" class="w-full" maxlength="254" />
        </UFormField>
        <UFormField label="Notes for the host" name="notes" help="Everyone at the host reads these. The lead's own notes stay here">
          <UTextarea v-model="f.notes" :rows="2" class="w-full" maxlength="1000" />
        </UFormField>
      </form>
      <form v-else id="win-card" class="space-y-3" @submit.prevent="saveCard">
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="First day" name="validFrom"><UInput v-model="card.validFrom" type="date" class="w-full" /></UFormField>
          <UFormField label="Last day" name="validTo"><UInput v-model="card.validTo" type="date" class="w-full" /></UFormField>
        </div>
        <UFormField label="Add a product" name="pick">
          <USelectMenu v-model="pick" :items="choices" value-key="value" placeholder="Choose what they buy" class="w-full" />
        </UFormField>
        <ul v-if="card.rows.length" class="space-y-2" aria-label="Prices on the card">
          <li v-for="(r, i) in card.rows" :key="r.productId" class="rounded-md border border-default p-3">
            <div class="flex items-start justify-between gap-2">
              <span class="min-w-0 text-sm"><span class="font-medium">{{ productOf(r.productId)?.name }}</span> <span class="text-muted">· {{ BASIS[productOf(r.productId)?.priceBasis ?? ''] }}</span></span>
              <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="`Take ${productOf(r.productId)?.name} off the card`" @click="card.rows.splice(i, 1)" />
            </div>
            <UFormField label="Their price, GH₵" :name="`price-${i}`" :error="low(r) ? `At least ${staffCedis(productOf(r.productId)?.floorPesewas)}, or it loses money` : undefined" :help="productOf(r.productId)?.floorPesewas != null ? `At least ${staffCedis(productOf(r.productId)?.floorPesewas)}` : undefined" required>
              <UInputNumber v-model="r.cedis" :min="0" :step="10" :step-snapping="false" :format-options="{ maximumFractionDigits: 2 }" class="w-full" />
            </UFormField>
          </li>
        </ul>
        <UFormField label="Why these prices" name="reason" required help="Kept in the company's price history">
          <UInput v-model="card.reason" class="w-full" maxlength="300" placeholder="Agreed with HR for 2027" />
        </UFormField>
        <UFormField label="Note" name="note">
          <UInput v-model="card.note" class="w-full" maxlength="500" />
        </UFormField>
        <p class="text-xs text-muted">Saving prices needs two-step sign-in on your account.</p>
      </form>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <template v-if="!made">
          <UButton label="Only mark it won" color="neutral" variant="ghost" @click="open = false; emit('plain')" />
          <UButton type="submit" form="win-company" label="Make it a Company" :loading="busy" :disabled="!f.host || f.name.trim().length < 2" />
        </template>
        <template v-else>
          <UButton label="Later" color="neutral" variant="ghost" @click="open = false" />
          <UButton type="submit" form="win-card" label="Save the rate card" :loading="busy" :disabled="!cardReady" />
        </template>
      </div>
    </template>
  </UModal>
</template>
