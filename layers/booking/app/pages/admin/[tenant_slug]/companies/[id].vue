<script setup lang="ts">
/**
 * One company (#63, D223, D224): its details for invoices, its rate cards
 * (a price per unit for each product it agreed, for a year at most by default (System → Bookings, #663), never
 * below what the product costs us) and its invoices. Owners and admins
 * change them; everyone in the host reads. docs/manual/31-companies-and-invoices.md
 */
import { amountRange, COMPANY_DEFAULTS, type CompanyRules } from '../../../../../shared/utils/companyRules'
import { fetchProblem, staffCedis } from '../../../../../shared/utils/staff'
import { lastCardDay } from '../../../../../shared/utils/corporate'
import { cardChanges, type CardChange } from '../../../../../shared/utils/rateCardChange'

interface Price { productId: string, slug: string, name: string, priceBasis: string, unitPricePesewas: number, guestPricePesewas: number | null, dearestPricePesewas: number | null, floorPesewas: number | null }
interface Card { id: string, validFrom: string, validTo: string, note: string | null, updatedAt: string, inForce: boolean, prices: Price[] }
interface Product { id: string, slug: string, name: string, kind: string, priceBasis: string, status: string, guestPricePesewas: number | null, /** A stay's dearest night (#209): a card price covers any night */ dearestPricePesewas: number | null, floorPesewas: number | null }
interface Account { id: string, name: string, address: string | null, tin: string | null, billingEmail: string | null, notes: string | null, active: boolean, defaultAllowancePesewas: number | null }
interface Trip { code: string, onDate: string, status: string, guests: number, totalPesewas: number | null, team: boolean, paidPesewas: number, creditDueOn: string | null }
interface Data { account: Account, trips: Trip[], cards: Card[], products: Product[], invoices: Array<{ number: string, status: string, totalPesewas: number, issuedAt: string, bookingCode: string }>, canEdit: boolean, credit: Credit | null, canGrantCredit: boolean, link: { createdAt: string, expiresOn: string } | null, /** What its agreed prices were, who changed them and why (#779, D380) */ priceHistory: Array<{ id: string, at: string, by: string, reason: string, card: { validFrom: string, validTo: string }, changes: CardChange[] }>, /** System → Bookings (#663) */ bounds?: CompanyRules }
interface Credit { days: number, limitPesewas: number, owedPesewas: number, leftPesewas: number, overdue: boolean }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const id = computed(() => String(route.params.id))
const toast = useToast()
const { data, error, refresh } = await useFetch<Data>(() => `/api/host/${slug.value}/companies/${id.value}`)
useHead({ title: () => data.value ? `${data.value.account.name} · Companies` : 'Company' })

const BASIS: Record<string, string> = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }

// Details
const editing = ref(false)
const form = reactive({ name: '', address: '', tin: '', billingEmail: '', notes: '', active: true, allowance: '' })
function startEdit() {
  const a = data.value!.account
  Object.assign(form, { name: a.name, address: a.address ?? '', tin: a.tin ?? '', billingEmail: a.billingEmail ?? '', notes: a.notes ?? '', active: a.active, allowance: a.defaultAllowancePesewas != null ? String(a.defaultAllowancePesewas / 100) : '' })
  editing.value = true
}
const saving = ref(false)
async function saveDetails() {
  saving.value = true
  try {
    const { allowance, ...rest } = form
    const cedis = allowance.trim() ? Number(allowance.replace(/[,\s]/g, '').replace(/^GH₵/i, '')) : null
    if (cedis != null && !Number.isFinite(cedis)) {
      toast.add({ title: 'Not saved', description: 'Type the team allowance in cedis, like 250 or 250.50, or leave it empty.', color: 'error' })
      return
    }
    await $fetch(`/api/host/${slug.value}/companies/${id.value}`, { method: 'PUT', body: { ...rest, defaultAllowancePesewas: cedis == null ? null : Math.round(cedis * 100) } })
    editing.value = false
    toast.add({ title: 'Company saved', color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    saving.value = false
  }
}

// Credit terms (#583, D254): only a sys-admin with two-step sign-in grants them
const creditEditing = ref(false)
const creditForm = reactive({ days: '30', limit: '' })
function editCredit() {
  const c = data.value!.credit
  Object.assign(creditForm, { days: String(c?.days ?? Math.min(30, data.value?.bounds?.creditDaysMax ?? 30)), limit: c ? String(c.limitPesewas / 100) : '' })
  creditEditing.value = true
}
async function saveCredit(off = false) {
  const days = Number(creditForm.days)
  const limit = Number(creditForm.limit.replace(/[,\s]/g, ''))
  if (!off && (!Number.isFinite(days) || !Number.isFinite(limit) || !creditForm.limit.trim())) {
    toast.add({ title: 'Not saved', description: 'Give the net days and the credit limit in cedis.', color: 'error' })
    return
  }
  saving.value = true
  try {
    await $fetch(`/api/host/${slug.value}/companies/${id.value}/credit`, { method: 'PUT', body: { credit: off ? null : { days: Math.round(days), limitPesewas: Math.round(limit * 100) } } })
    creditEditing.value = false
    toast.add({ title: off ? 'Credit taken off' : 'Credit terms saved', description: off ? 'Bookings already on credit keep theirs.' : undefined, color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    saving.value = false
  }
}

// The company's booking link (#585, D256): shown once when made; only its last day after that
const madeLink = ref<{ url: string, expiresOn: string } | null>(null)
const linkBusy = ref(false)
async function makeLink() {
  linkBusy.value = true
  try {
    madeLink.value = await $fetch<{ url: string, expiresOn: string }>(`/api/host/${slug.value}/companies/${id.value}/link`, { method: 'POST' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'No link made', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    linkBusy.value = false
  }
}
async function endLink() {
  linkBusy.value = true
  try {
    await $fetch(`/api/host/${slug.value}/companies/${id.value}/link`, { method: 'DELETE' })
    madeLink.value = null
    toast.add({ title: 'Link ended', description: 'It stops working at once. Phones that kept it price the usual way.', color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not ended', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    linkBusy.value = false
  }
}
async function copyLink() {
  if (!madeLink.value) return
  try {
    await navigator.clipboard.writeText(madeLink.value.url)
    toast.add({ title: 'Link copied', color: 'success' })
  }
  catch {
    toast.add({ title: 'Copy it from the box', color: 'warning' })
  }
}

// A rate card: dates, a note, and a price in cedis per product's unit. `basis` is that unit as this window shows it, sent with the price (#1003)
interface CardRow { productId: string, cedis: number | null, basis: string }
const cardOpen = ref(false)
const cardId = ref<string | null>(null)
const card = reactive<{ validFrom: string, validTo: string, note: string, rows: CardRow[] }>({ validFrom: '', validTo: '', note: '', rows: [] })
/** The version of the card the window opened with: a save from an old one is told, not written over */
const seenAt = ref<string | null>(null)
function openCard(c: Card | null) {
  cardId.value = c?.id ?? null
  seenAt.value = c?.updatedAt ?? null
  const from = c?.validFrom ?? new Date().toISOString().slice(0, 10)
  Object.assign(card, { validFrom: from, validTo: c?.validTo ?? lastCardDay(from, months.value), note: c?.note ?? '', rows: c ? c.prices.map(p => ({ productId: p.productId, cedis: p.unitPricePesewas / 100, basis: p.priceBasis })) : [] })
  reason.value = ''
  cardOpen.value = true
}
const productOf = (pid: string) => data.value?.products.find(p => p.id === pid) ?? data.value?.cards.flatMap(c => c.prices).find(p => p.productId === pid)
const choices = computed(() => (data.value?.products ?? []).filter(p => !card.rows.some(r => r.productId === p.id)).map(p => ({ label: p.name, value: p.id, description: `${p.guestPricePesewas != null ? `${staffCedis(p.guestPricePesewas)}${p.dearestPricePesewas != null ? ` to ${staffCedis(p.dearestPricePesewas)}` : ''} ${BASIS[p.priceBasis] ?? ''}` : 'no guest price yet'}${p.status === 'draft' ? ' · draft' : ''}` })))
const pick = ref<string | null>(null)
watch(pick, (v) => {
  if (!v) return
  const p = data.value?.products.find(x => x.id === v)
  // A card's price is for any night (D313): a stay starts at its dearest, for staff to bring down
  const start = p?.dearestPricePesewas ?? p?.guestPricePesewas
  card.rows.push({ productId: v, cedis: start != null ? start / 100 : null, basis: p?.priceBasis ?? '' })
  // Once the picker has the choice: cleared in the same tick, it never heard and showed the product's id (#919)
  void nextTick(() => { pick.value = null })
})
const floorOf = (pid: string) => {
  const p = productOf(pid) as { floorPesewas?: number | null } | undefined
  return p?.floorPesewas ?? null
}
const low = (r: { productId: string, cedis: number | null }) => r.cedis != null && floorOf(r.productId) != null && Math.round(r.cedis * 100) < floorOf(r.productId)!
const DAY = /^\d{4}-\d{2}-\d{2}$/
/** How long a card may run, from System → Bookings (#663; a year by default) */
const bounds = computed(() => data.value?.bounds ?? COMPANY_DEFAULTS)
const months = computed(() => bounds.value.cardMaxMonths)
/** "a year", or "6 months" */
const span = computed(() => months.value === 12 ? 'a year' : `${months.value} ${months.value === 1 ? 'month' : 'months'}`)
/** A card already agreed keeps its dates (#663): the months in force apply only when its dates change */
const storedCard = computed(() => cardId.value ? data.value?.cards.find(c => c.id === cardId.value) : undefined)
const sameDates = computed(() => !!storedCard.value && storedCard.value.validFrom === card.validFrom && storedCard.value.validTo === card.validTo)
const tooLong = computed(() => DAY.test(card.validFrom) && DAY.test(card.validTo) && !sameDates.value && card.validTo > lastCardDay(card.validFrom, months.value))
const datesOk = computed(() => DAY.test(card.validFrom) && DAY.test(card.validTo) && card.validTo >= card.validFrom && !tooLong.value)
const cardReady = computed(() => datesOk.value && card.rows.length > 0 && card.rows.every(r => r.cedis != null && r.cedis > 0 && !low(r)))
// New prices or days need a reason (#779, D380): the same rule the server refuses by. The version is the one the window opened with
const reason = ref('')
const pricesMove = computed(() => {
  const was = storedCard.value
  const facts = (validFrom: string, validTo: string, rows: Array<{ productId: string, pesewas: number }>) => ({ validFrom, validTo, prices: Object.fromEntries(rows.map(r => [r.productId, { name: '', pesewas: r.pesewas }])) })
  return cardChanges(was ? facts(was.validFrom, was.validTo, was.prices.map(p => ({ productId: p.productId, pesewas: p.unitPricePesewas }))) : null, facts(card.validFrom, card.validTo, card.rows.map(r => ({ productId: r.productId, pesewas: Math.round((r.cedis ?? 0) * 100) })))).length > 0
})
const savingCard = ref(false)
async function saveCard() {
  if (pricesMove.value && reason.value.trim().length < 3) {
    toast.add({ title: cardId.value ? 'Say why these prices change' : 'Say why, in a few words', description: 'It is kept in the company\'s price history.', color: 'error' })
    document.getElementById('card-reason')?.focus()
    return
  }
  savingCard.value = true
  try {
    const body = { validFrom: card.validFrom, validTo: card.validTo, note: card.note || null, prices: card.rows.map(r => ({ productId: r.productId, unitPricePesewas: Math.round((r.cedis ?? 0) * 100), priceBasis: r.basis || undefined })), ...(pricesMove.value ? { reason: reason.value.trim() } : {}), ...(seenAt.value ? { seenAt: seenAt.value } : {}) }
    await $fetch(`/api/host/${slug.value}/companies/${id.value}/cards${cardId.value ? `/${cardId.value}` : ''}`, { method: cardId.value ? 'PUT' : 'POST', body })
    toast.add({ title: 'Rate card saved', description: 'It starts the quote on this company\'s bookings in its dates.', color: 'success' })
    // Read again before the window closes: opened on the old version, the next save would be refused as someone else's
    await refresh()
    cardOpen.value = false
  }
  catch (e) {
    toast.add({ title: 'Rate card not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    savingCard.value = false
  }
}
</script>

<template>
  <UDashboardPanel :id="`company-${id}`">
    <template #header>
      <UDashboardNavbar :title="data?.account.name ?? 'Company'">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton :to="`/admin/${slug}/companies`" icon="i-lucide-arrow-left" color="neutral" variant="ghost" label="Companies" class="hidden sm:inline-flex" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'No such company here' : 'Could not load the company'" :description="error.statusMessage || error.message" />
      <div v-else-if="data" class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="min-w-0 space-y-4">
          <UCard>
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-semibold text-highlighted">Rate cards</h2>
                <UButton v-if="data.canEdit" size="sm" icon="i-lucide-plus" label="Add a card" @click="openCard(null)" />
              </div>
            </template>
            <p v-if="!data.cards.length" class="text-sm text-muted">No rate card yet. A card holds the prices agreed with this company for up to {{ span }}; it starts the quote on their bookings.</p>
            <div v-for="c in data.cards" :key="c.id" class="mb-4 last:mb-0">
              <div class="mb-2 flex flex-wrap items-center gap-2">
                <span class="font-medium">{{ c.validFrom }} to {{ c.validTo }}</span>
                <UBadge v-if="c.inForce" color="success" variant="subtle" size="sm">In force</UBadge>
                <UBadge v-else-if="c.validTo < new Date().toISOString().slice(0, 10)" color="neutral" variant="subtle" size="sm">Ended</UBadge>
                <UBadge v-else color="info" variant="subtle" size="sm">Starts later</UBadge>
                <UButton v-if="data.canEdit" size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" label="Change" @click="openCard(c)" />
              </div>
              <p v-if="c.note" class="mb-2 text-sm text-muted">{{ c.note }}</p>
              <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
                <table class="w-full text-sm">
                  <thead class="text-left text-xs text-muted">
                    <tr><th class="py-1 font-normal">Product</th><th class="py-1 text-right font-normal">Their price</th><th class="py-1 text-right font-normal">Guest price</th><th class="py-1 text-right font-normal">Lowest</th></tr>
                  </thead>
                  <tbody>
                    <tr v-for="p in c.prices" :key="p.productId" class="border-t border-default">
                      <td class="py-1">{{ p.name }} <span class="text-muted">· {{ BASIS[p.priceBasis] ?? p.priceBasis }}</span></td>
                      <td class="py-1 text-right tabular-nums">{{ staffCedis(p.unitPricePesewas) }}</td>
                      <td class="py-1 text-right tabular-nums text-muted">{{ staffCedis(p.guestPricePesewas) }}{{ p.dearestPricePesewas != null ? ` to ${staffCedis(p.dearestPricePesewas)}` : '' }}</td>
                      <td class="py-1 text-right tabular-nums text-muted" :class="p.floorPesewas != null && p.unitPricePesewas < p.floorPesewas ? 'text-error' : ''">{{ staffCedis(p.floorPesewas) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p class="mt-3 text-xs text-muted">Prices include taxes, like every price. Lowest: the least that loses nothing once the partner, Paystack's fee and today's taxes are paid. A card only starts a quote: you can still change a price on a booking, with a reason.</p>
            <details v-if="data.priceHistory.length" class="mt-4 text-sm">
              <summary class="cursor-pointer text-muted">Price history ({{ data.priceHistory.length }})</summary>
              <ul class="mt-2 space-y-2 text-muted">
                <li v-for="h in data.priceHistory" :key="h.id">
                  {{ h.at.slice(0, 16).replace('T', ' ') }} · {{ h.by }} · “{{ h.reason }}” · card {{ h.card.validFrom }} to {{ h.card.validTo }}
                  <span v-for="(c, n) in h.changes" :key="n" class="block">{{ c.label }}: {{ c.before }} → {{ c.after }}</span>
                </li>
              </ul>
            </details>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold text-highlighted">Trips</h2>
            </template>
            <p v-if="!data.trips.length" class="text-sm text-muted">None yet. Name this company on a booking's Company card.</p>
            <div v-else class="overflow-x-auto" tabindex="0" role="region" aria-label="Trips table, scrolls sideways">
              <table class="w-full text-sm">
                <thead class="text-left text-xs text-muted">
                  <tr><th class="py-1 pr-3 font-normal">Booking</th><th class="py-1 pr-3 font-normal">Date</th><th class="py-1 pr-3 font-normal">Status</th><th class="py-1 pl-3 text-right font-normal">Total</th><th class="py-1 pl-3 text-right font-normal">They paid</th></tr>
                </thead>
                <tbody>
                  <tr v-for="t in data.trips" :key="t.code" class="border-t border-default">
                    <td class="whitespace-nowrap py-1 pr-3"><NuxtLink :to="`/admin/${slug}/bookings/${t.code}`" class="font-medium text-primary hover:underline">{{ t.code }}</NuxtLink><span v-if="t.team" class="text-muted"> · team share</span></td>
                    <td class="whitespace-nowrap py-1 pr-3">{{ t.onDate }}</td>
                    <td class="py-1 pr-3">{{ t.status.replace(/_/g, ' ') }}<span v-if="t.creditDueOn" class="text-muted"> · on credit, due {{ t.creditDueOn }}</span></td>
                    <td class="py-1 pl-3 text-right tabular-nums whitespace-nowrap">{{ staffCedis(t.totalPesewas) }}</td>
                    <td class="py-1 pl-3 text-right tabular-nums whitespace-nowrap">{{ staffCedis(t.paidPesewas) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="mt-3 text-xs text-muted">They paid: what the company paid towards each, less refunds. On a team trip split by its budget, that's the company's own share; team members' extras aren't counted.</p>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold text-highlighted">Invoices</h2>
            </template>
            <p v-if="!data.invoices.length" class="text-sm text-muted">None yet. Issue one from a booking named for this company.</p>
            <ul v-else class="divide-y divide-default text-sm">
              <li v-for="i in data.invoices" :key="i.number" class="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <a :href="`/api/host/${slug}/invoices/${i.number}`" class="font-medium text-primary hover:underline">{{ i.number }}</a>
                  <span class="text-muted"> · <NuxtLink :to="`/admin/${slug}/bookings/${i.bookingCode}`" class="hover:underline">{{ i.bookingCode }}</NuxtLink> · {{ i.issuedAt.slice(0, 10) }}</span>
                  <UBadge v-if="i.status === 'void'" color="neutral" variant="subtle" size="sm" class="ml-1">Void</UBadge>
                </span>
                <span class="tabular-nums" :class="i.status === 'void' ? 'text-muted line-through' : ''">{{ staffCedis(i.totalPesewas) }}</span>
              </li>
            </ul>
          </UCard>
        </div>

        <div class="space-y-4">
        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted">Details</h2>
              <UButton v-if="data.canEdit && !editing" size="sm" color="neutral" variant="outline" icon="i-lucide-pencil" label="Change" @click="startEdit" />
            </div>
          </template>
          <form v-if="editing" class="space-y-3" @submit.prevent="saveDetails">
            <UFormField label="Registered name" name="name" required>
              <UInput v-model="form.name" class="w-full" maxlength="120" />
            </UFormField>
            <UFormField label="Address" name="address">
              <UTextarea v-model="form.address" :rows="2" class="w-full" maxlength="300" />
            </UFormField>
            <UFormField label="TIN" name="tin">
              <UInput v-model="form.tin" class="w-full" maxlength="20" />
            </UFormField>
            <UFormField label="Billing email" name="billingEmail" help="Never printed on invoices">
              <UInput v-model="form.billingEmail" type="email" class="w-full" maxlength="254" />
            </UFormField>
            <UFormField label="Notes for staff" name="notes">
              <UTextarea v-model="form.notes" :rows="2" class="w-full" maxlength="1000" />
            </UFormField>
            <UFormField label="Team allowance per person, GH₵" name="allowance" :help="`${amountRange(bounds.teamMoneyMinPesewas, bounds.teamMoneyMaxPesewas)}. Set on a team trip's budget when you link the trip and it has none; the organisers can change it for the trip`">
              <UInput v-model="form.allowance" inputmode="decimal" class="w-full" placeholder="None" />
            </UFormField>
            <UCheckbox v-model="form.active" label="Active: can be named on new bookings" />
            <div class="flex justify-end gap-2">
              <UButton label="Cancel" color="neutral" variant="ghost" @click="editing = false" />
              <UButton type="submit" label="Save" :loading="saving" />
            </div>
          </form>
          <dl v-else class="space-y-2 text-sm">
            <div><dt class="text-muted">Name</dt><dd class="font-medium">{{ data.account.name }} <UBadge v-if="!data.account.active" color="neutral" variant="subtle" size="sm">Inactive</UBadge></dd></div>
            <div><dt class="text-muted">Address</dt><dd class="whitespace-pre-line">{{ data.account.address ?? '—' }}</dd></div>
            <div><dt class="text-muted">TIN</dt><dd>{{ data.account.tin ?? '—' }}</dd></div>
            <div v-if="data.canEdit"><dt class="text-muted">Billing email</dt><dd>{{ data.account.billingEmail ?? '—' }}</dd></div>
            <div><dt class="text-muted">Team allowance per person</dt><dd>{{ data.account.defaultAllowancePesewas != null ? staffCedis(data.account.defaultAllowancePesewas) : '—' }}</dd></div>
            <div v-if="data.account.notes"><dt class="text-muted">Notes</dt><dd class="whitespace-pre-line">{{ data.account.notes }}</dd></div>
          </dl>
        </UCard>

        <UCard v-if="data.canEdit">
          <template #header>
            <h2 class="font-semibold text-highlighted">Booking link</h2>
          </template>
          <div class="space-y-3 text-sm">
            <p class="text-muted">The company's people book through it without signing in: stops on the rate card show its prices, and each booking is in the company's name.</p>
            <div v-if="madeLink" class="space-y-2">
              <p class="font-medium">Copy it now and send it to the company: it isn't shown again.</p>
              <UInput :model-value="madeLink.url" readonly class="w-full" aria-label="The booking link" />
              <UButton size="sm" icon="i-lucide-copy" label="Copy the link" @click="copyLink" />
            </div>
            <p v-if="data.link">Live until <b>{{ data.link.expiresOn }}</b> (made {{ data.link.createdAt.slice(0, 10) }}).</p>
            <p v-else-if="!madeLink">No live link.</p>
            <div class="flex flex-wrap gap-2">
              <UButton size="sm" :label="data.link ? 'Make a new link' : 'Make a booking link'" icon="i-lucide-link" :loading="linkBusy" :disabled="!data.account.active" @click="makeLink" />
              <UButton v-if="data.link" size="sm" color="error" variant="outline" label="End the link" :loading="linkBusy" @click="endLink" />
            </div>
            <p v-if="data.link" class="text-xs text-muted">A new link ends this one.</p>
          </div>
        </UCard>

        <UCard v-if="data.canEdit">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="font-semibold text-highlighted">Credit</h2>
              <UButton v-if="data.canGrantCredit && !creditEditing" size="sm" color="neutral" variant="outline" icon="i-lucide-pencil" :label="data.credit ? 'Change' : 'Set terms'" @click="editCredit" />
            </div>
          </template>
          <form v-if="creditEditing" class="space-y-3" @submit.prevent="saveCredit()">
            <UFormField label="Net days after the trip" name="creditDays" :help="`1 to ${bounds.creditDaysMax}`">
              <UInput v-model="creditForm.days" inputmode="numeric" class="w-full" />
            </UFormField>
            <UFormField label="Credit limit, GH₵" name="creditLimit" :help="`The most it may owe at once: ${amountRange(bounds.creditLimitMinPesewas, bounds.creditLimitMaxPesewas)}`">
              <UInput v-model="creditForm.limit" inputmode="decimal" class="w-full" />
            </UFormField>
            <p class="text-xs text-muted">82Brands carries this credit: partners are paid before the company pays. Agree the terms with Finance first.</p>
            <div class="flex flex-wrap justify-end gap-2">
              <UButton v-if="data.credit" label="No credit" color="error" variant="ghost" :loading="saving" @click="saveCredit(true)" />
              <UButton label="Cancel" color="neutral" variant="ghost" @click="creditEditing = false" />
              <UButton type="submit" label="Save" :loading="saving" />
            </div>
          </form>
          <dl v-else-if="data.credit" class="space-y-2 text-sm">
            <div><dt class="text-muted">Terms</dt><dd>{{ data.credit.days }} days after the trip, up to {{ staffCedis(data.credit.limitPesewas) }}</dd></div>
            <div><dt class="text-muted">Owed now</dt><dd class="tabular-nums">{{ staffCedis(data.credit.owedPesewas) }} <UBadge v-if="data.credit.overdue" color="error" variant="subtle" size="sm">Overdue</UBadge></dd></div>
            <div><dt class="text-muted">Credit left</dt><dd class="tabular-nums">{{ staffCedis(data.credit.leftPesewas) }}</dd></div>
          </dl>
          <p v-else class="text-sm text-muted">No credit: the company pays the deposit and balance through the booking's link. {{ data.canGrantCredit ? '' : 'Only 82Brands grants credit.' }}</p>
        </UCard>
        </div>
      </div>

      <UModal v-model:open="cardOpen" :title="cardId ? 'Change the rate card' : 'Add a rate card'" :description="`A price per unit for each product agreed, for ${span} at most. Prices include taxes.`">
        <template #body>
          <form id="rate-card" class="space-y-3" @submit.prevent="saveCard">
            <div class="flex flex-wrap gap-2">
              <UFormField label="First day" name="validFrom">
                <UInput v-model="card.validFrom" type="date" />
              </UFormField>
              <UFormField label="Last day" name="validTo" :error="tooLong ? `${span.charAt(0).toUpperCase()}${span.slice(1)} at most: to ${lastCardDay(card.validFrom, months)}` : undefined">
                <UInput v-model="card.validTo" type="date" />
              </UFormField>
            </div>
            <UFormField label="Note" name="note" help="What was agreed, with whom">
              <UInput v-model="card.note" class="w-full" maxlength="500" />
            </UFormField>
            <ul class="space-y-2">
              <li v-for="(r, n) in card.rows" :key="r.productId" class="flex flex-wrap items-end gap-2">
                <UFormField :label="productOf(r.productId)?.name ?? 'Product'" :name="`price-${n}`" class="grow" :error="low(r) ? `At least ${staffCedis(floorOf(r.productId))}` : undefined" :help="`GH₵ ${BASIS[r.basis] ?? ''}${floorOf(r.productId) != null ? ` · lowest ${staffCedis(floorOf(r.productId))}` : ' · no lowest until it has a rate'}`">
                  <UInput v-model.number="r.cedis" type="number" min="0.01" step="0.01" inputmode="decimal" class="w-full" />
                </UFormField>
                <UButton icon="i-lucide-x" color="neutral" variant="ghost" :aria-label="`Take ${productOf(r.productId)?.name ?? 'it'} off`" @click="card.rows.splice(n, 1)" />
              </li>
            </ul>
            <USelectMenu v-model="pick" :items="choices" value-key="value" placeholder="Add a product" class="w-full" />
            <!-- Agreed prices (#779, D380): two-step sign-in and a reason; quotes already sent keep theirs -->
            <UFormField v-if="pricesMove && card.rows.length" :label="cardId ? 'Why do these prices change?' : 'Why these prices?'" name="card-reason" help="Kept in the company's price history. You need two-step sign-in on. Quotes already sent keep their prices.">
              <UInput id="card-reason" v-model="reason" maxlength="300" class="w-full" />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="cardOpen = false" />
            <UButton type="submit" form="rate-card" label="Save the card" :loading="savingCard" :disabled="!cardReady" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
