<script setup lang="ts">
/**
 * A host's brand add-on (#142, D38, D304): the logo, colours, heading font and
 * corners for its own pages, with a preview and their contrast, who 82Brands
 * bills, and the invoices. Owners and admins edit the brand; only a sys-admin
 * with two-step sign-in switches it on, raises invoices and records them paid.
 * docs/manual/36-host-brand.md
 */
import { BRAND_RADII, BRAND_START, brandContrast, type BrandInput } from '../../../../../shared/utils/hostBrand'
import { THEME_FONTS } from '../../../../../shared/utils/themeRules'
import { themeStyle } from '../../../../../shared/utils/themeSkin'
import { fetchProblem, staffCedis } from '../../../../../../booking/shared/utils/staff'

// A named type: the browser never writes a paid status (D87)
type Standing = 'issued' | 'paid' | 'void'
interface Invoice { number: string, status: Standing, totalPesewas: number, issuedAt: string, from: string, to: string, paidOn: string | null, voidReason: string | null }
interface Data { host: string, enabled: boolean, brand: BrandInput | null, invoices: Invoice[], canEdit: boolean, canBill: boolean }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const toast = useToast()
const base = computed(() => `/api/host/${slug.value}/brand`)
const { data, error, refresh } = await useFetch<Data>(() => base.value)
useHead({ title: 'Your brand' })

const form = reactive({ logoUrl: '', accent: '', accentInk: '', headingFont: '', radius: '', billingName: '', billingAddress: '', billingTin: '', billingEmail: '' })
watch(data, (d) => {
  const b = d?.brand ?? BRAND_START
  Object.assign(form, { logoUrl: b.logoUrl ?? '', accent: b.accent, accentInk: b.accentInk, headingFont: b.headingFont, radius: b.radius, billingName: b.billingName ?? '', billingAddress: b.billingAddress ?? '', billingTin: b.billingTin ?? '', billingEmail: b.billingEmail ?? '' })
}, { immediate: true })

const hex = /^#[0-9a-f]{6}$/i
const contrast = computed(() => hex.test(form.accent) && hex.test(form.accentInk) ? brandContrast(form.accent, form.accentInk) : null)
const previewStyle = computed(() => themeStyle({ accent: form.accent, accentInk: form.accentInk, headingFont: form.headingFont, radius: form.radius }))
const radiusLabel: Record<string, string> = { '0rem': 'Square', '0.25rem': 'Barely rounded', '0.5rem': 'Slightly rounded', '0.75rem': 'Rounded (the site\'s)', '1rem': 'Very rounded', '1.5rem': 'Pill-like' }
const radiusItems = BRAND_RADII.map(v => ({ value: v, label: radiusLabel[v]! }))

const busy = ref('')
/** Runs one change, says how it went and reads the page again */
async function act(key: string, done: string, run: () => Promise<unknown>) {
  busy.value = key
  try {
    await run()
    toast.add({ title: done, color: 'success' })
    await refresh()
    return true
  }
  catch (e) {
    toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' })
    return false
  }
  finally {
    busy.value = ''
  }
}

const save = () => act('save', 'Brand saved', () => $fetch(base.value, { method: 'PUT', body: { ...form } }))

const reason = ref('')
async function flip() {
  const on = !data.value!.enabled
  if (await act('switch', on ? 'The add-on is on' : 'The add-on is off', () => $fetch(`${base.value}/switch`, { method: 'POST', body: { on, reason: reason.value } }))) reason.value = ''
}

const bill = reactive({ amount: '', from: '', to: '', po: '' })
async function raise() {
  const cedis = Number(bill.amount.replace(/[,\s]/g, '').replace(/^GH₵/i, ''))
  if (!bill.amount.trim() || !Number.isFinite(cedis)) {
    toast.add({ title: 'Not done', description: 'Type the amount in cedis, like 500 or 500.50.', color: 'error' })
    return
  }
  if (await act('raise', 'Invoice raised', () => $fetch(`${base.value}/invoices`, { method: 'POST', body: { amountPesewas: Math.round(cedis * 100), from: bill.from, to: bill.to, po: bill.po || null } }))) Object.assign(bill, { amount: '', from: '', to: '', po: '' })
}

/** The invoice being marked paid or voided */
const open = ref<{ number: string, what: 'paid' | 'void' } | null>(null)
const paid = reactive({ paidOn: '', reference: '', seen: false })
const voidReason = ref('')
function start(number: string, what: 'paid' | 'void') {
  Object.assign(paid, { paidOn: '', reference: '', seen: false })
  voidReason.value = ''
  open.value = { number, what }
}
async function finish() {
  const { number, what } = open.value!
  const body = what === 'paid' ? { ...paid } : { reason: voidReason.value }
  if (await act('finish', what === 'paid' ? `${number} marked paid` : `${number} voided`, () => $fetch(`${base.value}/invoices/${number}/${what}`, { method: 'POST', body }))) open.value = null
}
const STATUS = { issued: { label: 'To pay', color: 'warning' }, paid: { label: 'Paid', color: 'success' }, void: { label: 'Void', color: 'neutral' } } as const
</script>

<template>
  <UAlert v-if="error" color="error" variant="subtle" title="Could not load the brand" :description="error.statusMessage || error.message" />
  <template v-else-if="data">
    <UPageCard variant="subtle" title="Your brand on your own pages" description="A paid add-on that 82Brands switches on. While it is on, your stay, experience, partner and occasion pages show your logo over a small Booked through mark. Your stay, experience and partner pages also use your colours, heading font and corners; occasion pages keep their occasion's look. Checkout, receipts and emails stay 82Brands'.">
      <div>
        <UBadge :color="data.enabled ? 'success' : 'neutral'" variant="subtle" :label="data.enabled ? 'On: guests see it' : 'Off: guests see the site\'s brand'" />
      </div>
    </UPageCard>

    <UCard>
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <UFormField label="Logo link" name="logoUrl" help="Starts https://. A wide logo reads best. Leave empty to show your name.">
          <UInput v-model="form.logoUrl" class="w-full" :disabled="!data.canEdit" />
        </UFormField>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Accent colour" name="accent" help="Buttons and links, as #RRGGBB">
            <div class="flex gap-2">
              <input v-model="form.accent" type="color" aria-label="Pick the accent colour" class="h-8 w-10 shrink-0" :disabled="!data.canEdit">
              <UInput v-model="form.accent" class="w-full" :disabled="!data.canEdit" />
            </div>
          </UFormField>
          <UFormField label="Text on the accent" name="accentInk" help="Usually white or near black">
            <div class="flex gap-2">
              <input v-model="form.accentInk" type="color" aria-label="Pick the colour of text on the accent" class="h-8 w-10 shrink-0" :disabled="!data.canEdit">
              <UInput v-model="form.accentInk" class="w-full" :disabled="!data.canEdit" />
            </div>
          </UFormField>
          <UFormField label="Heading font" name="headingFont">
            <USelect v-model="form.headingFont" :items="[...THEME_FONTS]" class="w-full" :disabled="!data.canEdit" />
          </UFormField>
          <UFormField label="Corners" name="radius">
            <USelect v-model="form.radius" :items="radiusItems" class="w-full" :disabled="!data.canEdit" />
          </UFormField>
        </div>

        <!-- The guest's colours, light whatever the back office shows -->
        <div class="theme-scope flex flex-col items-start gap-3 rounded-lg border border-default p-4" :style="`${previewStyle}; background: var(--theme-bg); color: var(--theme-ink); color-scheme: light`" data-brand-preview>
          <img v-if="form.logoUrl" :src="form.logoUrl" :alt="data.host" referrerpolicy="no-referrer" class="h-7 w-32 object-contain object-left">
          <p v-else class="font-semibold" style="font-family: var(--theme-font-heading)">{{ data.host }}</p>
          <p class="text-xl font-bold" style="font-family: var(--theme-font-heading)">A morning on the lake</p>
          <p class="text-sm underline" style="color: var(--theme-accent)">See what's included</p>
          <span class="px-4 py-2 text-sm font-semibold" style="background: var(--theme-accent); color: var(--theme-accent-ink); border-radius: var(--theme-radius)">Book this</span>
        </div>
        <p v-if="contrast" class="text-sm" :class="contrast.onAccent < 4.5 || contrast.accentAsText < 4.5 ? 'text-error' : 'text-muted'">
          Contrast: text on the accent {{ contrast.onAccent.toFixed(2) }}:1, the accent on the page {{ contrast.accentAsText.toFixed(2) }}:1. Both need 4.5:1.
        </p>

        <h2 class="font-semibold">
          Billing
        </h2>
        <div class="grid gap-4 sm:grid-cols-2">
          <UFormField label="Registered name" name="billingName" help="As your invoices name you">
            <UInput v-model="form.billingName" class="w-full" :disabled="!data.canEdit" />
          </UFormField>
          <UFormField label="TIN" name="billingTin">
            <UInput v-model="form.billingTin" class="w-full" :disabled="!data.canEdit" />
          </UFormField>
          <UFormField label="Address" name="billingAddress">
            <UTextarea v-model="form.billingAddress" :rows="2" class="w-full" :disabled="!data.canEdit" />
          </UFormField>
          <UFormField label="Billing email" name="billingEmail" help="Never printed on invoices">
            <UInput v-model="form.billingEmail" type="email" class="w-full" :disabled="!data.canEdit" />
          </UFormField>
        </div>
        <div v-if="data.canEdit">
          <UButton type="submit" label="Save brand" :loading="busy === 'save'" />
        </div>
        <p v-else class="text-sm text-muted">
          Only owners and admins can change it.
        </p>
      </form>
    </UCard>

    <UCard v-if="data.canBill">
      <div class="flex flex-col gap-4">
        <h2 class="font-semibold">
          82Brands: switch and invoice
        </h2>
        <form class="flex flex-col gap-2 sm:flex-row sm:items-end" @submit.prevent="flip">
          <UFormField label="Why" name="reason" class="grow" help="Kept in the audit log. Needs two-step sign-in.">
            <UInput v-model="reason" class="w-full" />
          </UFormField>
          <UButton type="submit" :label="data.enabled ? 'Switch off' : 'Switch on'" :color="data.enabled ? 'neutral' : 'primary'" :loading="busy === 'switch'" :disabled="!data.brand" />
        </form>
        <form class="grid gap-3 sm:grid-cols-2" @submit.prevent="raise">
          <UFormField label="Amount, GH₵ (taxes included)" name="amount">
            <UInput v-model="bill.amount" inputmode="decimal" class="w-full" />
          </UFormField>
          <UFormField label="Purchase order" name="po">
            <UInput v-model="bill.po" class="w-full" />
          </UFormField>
          <UFormField label="First day covered" name="from">
            <UInput v-model="bill.from" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Last day covered" name="to">
            <UInput v-model="bill.to" type="date" class="w-full" />
          </UFormField>
          <div>
            <UButton type="submit" label="Raise invoice" variant="soft" :loading="busy === 'raise'" />
          </div>
        </form>
      </div>
    </UCard>

    <UCard>
      <h2 class="mb-2 font-semibold">
        Invoices
      </h2>
      <p v-if="!data.invoices.length" class="text-sm text-muted">
        No invoices yet.
      </p>
      <ul v-else class="divide-y divide-default">
        <li v-for="i in data.invoices" :key="i.number" class="flex flex-col gap-2 py-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <a :href="`${base}/invoices/${i.number}`" class="font-medium underline underline-offset-2">{{ i.number }}</a>
              <p class="text-sm text-muted">
                {{ i.from }} to {{ i.to }} · {{ staffCedis(i.totalPesewas) }}<template v-if="i.paidOn"> · paid {{ i.paidOn }}</template><template v-if="i.voidReason"> · {{ i.voidReason }}</template>
              </p>
            </div>
            <div class="flex items-center gap-2">
              <UBadge :color="STATUS[i.status].color" variant="subtle" :label="STATUS[i.status].label" />
              <template v-if="data.canBill && i.status === 'issued'">
                <UButton size="xs" label="Record payment" variant="soft" @click="start(i.number, 'paid')" />
                <UButton size="xs" label="Void" color="neutral" variant="ghost" @click="start(i.number, 'void')" />
              </template>
            </div>
          </div>
          <form v-if="open?.number === i.number" class="flex flex-col gap-2 rounded-lg border border-default p-3" @submit.prevent="finish">
            <template v-if="open.what === 'paid'">
              <UFormField label="Day it reached the account" name="paidOn">
                <UInput v-model="paid.paidOn" type="date" />
              </UFormField>
              <UFormField label="Bank's reference" name="reference">
                <UInput v-model="paid.reference" class="w-full" />
              </UFormField>
              <UCheckbox v-model="paid.seen" :label="`I have seen ${staffCedis(i.totalPesewas)} in 82Brands' account`" />
            </template>
            <UFormField v-else label="Why is it void?" name="voidReason">
              <UInput v-model="voidReason" class="w-full" />
            </UFormField>
            <div class="flex gap-2">
              <UButton type="submit" size="xs" :label="open.what === 'paid' ? 'Mark paid' : 'Void it'" :disabled="open.what === 'paid' && !paid.seen" :loading="busy === 'finish'" />
              <UButton size="xs" label="Keep as it is" color="neutral" variant="ghost" @click="open = null" />
            </div>
          </form>
        </li>
      </ul>
    </UCard>
  </template>
</template>
