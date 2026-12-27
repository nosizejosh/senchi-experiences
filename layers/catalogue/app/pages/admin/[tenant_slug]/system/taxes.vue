<script setup lang="ts">
/**
 * System → Taxes (#549, D215, D216). Sys-admins only (the System guard, D27;
 * the API checks again). VAT, NHIL, GETFund and the tourism levy: each on or
 * off, its rate, which kinds of item it covers, and what guests see; the TIN
 * for receipts; when a gift card is taxed; withholding tax on payouts. A
 * worked example shows what a change does to a price before it's saved.
 * Withheld for GRA (#555): what was held back each month, by payee.
 * Saving needs two-step sign-in and a reason; changes apply from then on.
 * docs/manual/30-taxes.md
 */
import { DEFAULT_TAX_SETTINGS, ITEM_KINDS, KIND_LABEL, TAX_KEYS, percentOf, taxBreakdown, taxDiff, withholdingOn, type TaxKey, type TaxSettings, type WhtKind } from '../../../../../shared/utils/tax'

const toast = useToast()
interface Answer { settings: TaxSettings, updatedAt: string | null, defaults: TaxSettings, history: Array<{ id: string, at: string, by: string, reason: string, changes: Array<{ field: string, before: unknown, after: unknown }> }> }
const { data: current, refresh } = await useFetch<Answer>('/api/admin/taxes', { key: 'admin-taxes' })
const { data: orgs } = await useFetch<Array<{ id: string, name: string, isPartner: boolean, isHost: boolean, isPlatform: boolean }>>('/api/admin/organizations', { key: 'admin-orgs-for-taxes', default: () => [] })
const draft = ref<TaxSettings>(structuredClone(toRaw(current.value?.settings ?? DEFAULT_TAX_SETTINGS)))
watch(current, (c) => { if (c) draft.value = structuredClone(toRaw(c.settings)) })

const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const kindItems = ITEM_KINDS.map(k => ({ label: KIND_LABEL[k], value: k }))
/** Rates shown and typed as percents, kept as basis points */
const pct = (get: () => number, set: (v: number) => void) => computed({ get: () => get() / 100, set: (v: number) => set(Math.round(Number(v) * 100)) })
const rate = Object.fromEntries(TAX_KEYS.map(k => [k, pct(() => draft.value.lines[k].rateBp, (v) => { draft.value.lines[k].rateBp = v })])) as Record<TaxKey, ReturnType<typeof pct>>
const wht = {
  services: pct(() => draft.value.withholding.servicesBp, (v) => { draft.value.withholding.servicesBp = v }),
  goods: pct(() => draft.value.withholding.goodsBp, (v) => { draft.value.withholding.goodsBp = v }),
  works: pct(() => draft.value.withholding.worksBp, (v) => { draft.value.withholding.worksBp = v }),
  individuals: pct(() => draft.value.withholding.individualsBp, (v) => { draft.value.withholding.individualsBp = v })
}
const threshold = computed({ get: () => draft.value.withholding.thresholdPesewas / 100, set: (v: number) => { draft.value.withholding.thresholdPesewas = Math.round(Number(v) * 100) } })
/** Partners, and hosts, which 82Brands pays for their own stays and experiences (#730) */
const partners = computed(() => orgs.value.filter(o => (o.isPartner || o.isHost) && !o.isPlatform))
const whtKindItems = [{ label: 'Services', value: 'services' }, { label: 'Goods', value: 'goods' }, { label: 'Works', value: 'works' }, { label: 'Exempt (certificate on file)', value: 'exempt' }]
function partnerKind(id: string) {
  return computed({
    get: () => draft.value.withholding.partners[id] ?? 'services',
    set: (v: WhtKind) => {
      const next = { ...draft.value.withholding.partners }
      if (v === 'services') delete next[id]
      else next[id] = v
      draft.value.withholding.partners = next
    }
  })
}
const partnerKinds = computed(() => Object.fromEntries(partners.value.map(p => [p.id, partnerKind(p.id)])))

// A worked example, before saving: a day with a stay, a boat trip and a transfer, GH₵50 off
const example = computed(() => {
  const lines = [{ label: 'Stay, 1 night', kind: 'stay_night', amountPesewas: 60000 }, { label: 'Boat trip', kind: 'experience', amountPesewas: 25000 }, { label: 'Transfer', kind: 'transfer', amountPesewas: 15000 }]
  return { lines, b: taxBreakdown(lines, 5000, draft.value) }
})
const payoutExample = computed(() => withholdingOn(300000, { partnerId: null }, 0, draft.value.withholding))

/** The kinds whose taxes guests see itemised, as a list for the checkboxes */
const shownKinds = computed({
  get: () => ITEM_KINDS.filter(k => draft.value.show.kinds[k]),
  set: (v: string[]) => { draft.value.show.kinds = Object.fromEntries(ITEM_KINDS.map(k => [k, v.includes(k)])) as TaxSettings['show']['kinds'] }
})
const changes = computed(() => current.value ? taxDiff(current.value.settings, draft.value) : [])
const show = (v: unknown) => Array.isArray(v) ? v.map(x => KIND_LABEL[x as keyof typeof KIND_LABEL] ?? x).join(', ') || 'none' : typeof v === 'object' && v ? JSON.stringify(v) : String(v)
const reviewing = ref(false)
const reason = ref('')
const busy = ref(false)
async function save() {
  busy.value = true
  try {
    await $fetch('/api/admin/taxes', { method: 'PUT', body: { settings: draft.value, reason: reason.value, basedOn: current.value?.updatedAt ?? null } })
    toast.add({ title: 'Taxes saved', description: 'New quotes, bookings and payouts follow them; earlier ones keep theirs.' })
    reviewing.value = false
    reason.value = ''
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Taxes</h1>
      <p class="max-w-3xl text-sm text-muted">
        Guest prices include taxes: switching a tax on doesn't change what guests pay, it splits the price and shows what's left for 82Brands. Every bill itemises them. All start off at today's Ghana rates until the accountant confirms. Changes need two-step sign-in and a reason, and apply to new quotes, bookings and payouts.
      </p>
    </div>

    <div class="grid gap-4 lg:grid-cols-2">
      <fieldset v-for="k in TAX_KEYS" :key="k" class="space-y-3 rounded-lg border border-default p-4">
        <legend class="px-1 text-sm font-semibold">{{ draft.lines[k].label }}</legend>
        <USwitch v-model="draft.lines[k].on" :label="`Charge ${draft.lines[k].label}`" />
        <div class="grid grid-cols-2 gap-3">
          <UFormField label="Rate (%)"><UInputNumber v-model="rate[k].value" :min="0" :max="50" :step="0.25" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          <UFormField label="Name on bills"><UInput v-model="draft.lines[k].label" maxlength="40" /></UFormField>
        </div>
        <UFormField label="On these items"><UCheckboxGroup v-model="draft.lines[k].kinds" :items="kindItems" orientation="horizontal" class="flex-wrap" /></UFormField>
        <USwitch v-model="draft.show.lines[k]" label="Guests see it on their bill" />
      </fieldset>
    </div>

    <div class="grid gap-4 lg:grid-cols-3">
      <fieldset class="space-y-3 rounded-lg border border-default p-4">
        <legend class="px-1 text-sm font-semibold">What guests see</legend>
        <USwitch v-model="draft.show.breakdown" label="Show the taxes under totals" description="Off: guests see &quot;Includes taxes and levies&quot;" />
        <UFormField label="Itemise taxes on these items"><UCheckboxGroup v-model="shownKinds" :items="kindItems" /></UFormField>
        <USwitch v-model="draft.show.receiptsAll" label="Receipts itemise every tax" description="A receipt is the tax record: on, whatever the page shows" />
        <UFormField label="TIN or VAT number on receipts" help="Needed while VAT is on"><UInput v-model="draft.vatNumber" maxlength="20" placeholder="C00…" /></UFormField>
      </fieldset>
      <fieldset class="space-y-3 rounded-lg border border-default p-4">
        <legend class="px-1 text-sm font-semibold">Gift cards</legend>
        <UFormField label="Taxed">
          <USelect v-model="draft.giftCards.taxAt" :items="[{ label: 'When it is spent', value: 'spend' }, { label: 'When it is sold', value: 'sale' }]" class="w-full" />
        </UFormField>
        <UFormField v-if="draft.giftCards.taxAt === 'sale'" label="Taxed as"><USelect v-model="draft.giftCards.saleKind" :items="kindItems" class="w-full" /></UFormField>
        <p class="text-xs text-muted">When it is spent: the booking it pays carries the taxes. When it is sold: the card's price is split at the sale, and the share of a booking it pays isn't taxed again. Expiry is in Gift cards and codes → Settings.</p>
      </fieldset>
      <fieldset class="space-y-3 rounded-lg border border-default p-4">
        <legend class="px-1 text-sm font-semibold">Withholding tax on payouts</legend>
        <USwitch v-model="draft.withholding.on" label="Withhold on partner, host and affiliate payouts" />
        <div class="grid grid-cols-2 gap-3">
          <UFormField label="Services (%)"><UInputNumber v-model="wht.services.value" :min="0" :max="30" :step="0.5" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          <UFormField label="Goods (%)"><UInputNumber v-model="wht.goods.value" :min="0" :max="30" :step="0.5" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          <UFormField label="Works (%)"><UInputNumber v-model="wht.works.value" :min="0" :max="30" :step="0.5" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          <UFormField label="Individuals (%)"><UInputNumber v-model="wht.individuals.value" :min="0" :max="30" :step="0.5" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
        </div>
        <UFormField label="From a year's payments above (GH₵)" help="Whole cedis"><UInputNumber v-model="threshold" :min="0" :step="500" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
      </fieldset>
    </div>

    <fieldset v-if="partners.length" class="space-y-2 rounded-lg border border-default p-4">
      <legend class="px-1 text-sm font-semibold">What each partner and host supplies, for withholding</legend>
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <UFormField v-for="p in partners" :key="p.id" :label="p.name"><USelect v-model="partnerKinds[p.id]!.value" :items="whtKindItems" class="w-full" /></UFormField>
      </div>
    </fieldset>

    <section class="space-y-2 rounded-lg border border-default p-4" aria-label="Worked example">
      <h2 class="text-sm font-semibold text-highlighted">What these settings do to a bill</h2>
      <dl class="grid max-w-md grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm">
        <template v-for="l in example.lines" :key="l.label"><dt>{{ l.label }}</dt><dd class="text-right tabular-nums">{{ cedis(l.amountPesewas) }}</dd></template>
        <dt>Offer code</dt><dd class="text-right tabular-nums">−{{ cedis(5000) }}</dd>
        <dt class="font-medium">Guest pays</dt><dd class="text-right font-medium tabular-nums">{{ cedis(example.b.totalPesewas) }}</dd>
        <template v-for="t in example.b.taxes" :key="t.key"><dt class="pl-3 text-muted">includes {{ t.label }} {{ percentOf(t.rateBp) }}</dt><dd class="text-right tabular-nums text-muted">{{ cedis(t.amountPesewas) }}</dd></template>
        <dt class="pl-3 text-muted">before taxes</dt><dd class="text-right tabular-nums text-muted">{{ cedis(example.b.netPesewas) }}</dd>
      </dl>
      <p class="text-sm text-muted">A GH₵3,000 payout to a services partner past the threshold: withheld {{ cedis(payoutExample.withheldPesewas) }}, sent {{ cedis(payoutExample.paidPesewas) }}.</p>
    </section>

    <div class="flex flex-wrap items-center gap-2">
      <UButton label="Review and save" :disabled="!changes.length" @click="reason = ''; reviewing = true" />
      <UButton v-if="changes.length" label="Undo changes" color="neutral" variant="ghost" @click="draft = structuredClone(toRaw(current!.settings))" />
      <span class="text-xs text-muted">{{ changes.length ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} not saved` : 'Nothing changed' }}</span>
    </div>

    <AdminWithheldMonthly />

    <section class="space-y-2">
      <h2 class="text-sm font-semibold text-highlighted">History</h2>
      <p v-if="!current?.history.length" class="text-sm text-muted">No changes yet: these are the first values.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
        <li v-for="h in current.history" :key="h.id" class="p-3">
          <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”
          <span class="block text-xs text-muted">{{ h.changes.map(c => `${c.field}: ${show(c.before)} → ${show(c.after)}`).join(' · ') }}</span>
        </li>
      </ul>
    </section>

    <UModal :open="reviewing" title="Save these taxes?" description="New quotes, bookings and payouts follow them." @update:open="v => reviewing = v">
      <template #body>
        <ul class="mb-3 space-y-1 text-sm">
          <li v-for="c in changes" :key="c.field"><span class="font-mono text-xs">{{ c.field }}</span>: {{ show(c.before) }} → <b>{{ show(c.after) }}</b></li>
        </ul>
        <UFormField label="Why" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep editing" color="neutral" variant="ghost" @click="reviewing = false" />
          <UButton label="Save" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
        </div>
      </template>
    </UModal>
  </div>
</template>
