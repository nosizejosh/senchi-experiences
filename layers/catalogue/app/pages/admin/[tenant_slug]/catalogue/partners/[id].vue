<script setup lang="ts">
/**
 * One partner (#28): the agreement terms (D8, D9) and the partner's
 * operating details, kept by the host in Phase 0 because partners don't sign
 * in yet. Payout details are a Paystack recipient code only.
 */
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const id = computed(() => route.params.id as string)
const toast = useToast()

interface Tier { minDaysBefore: number, partnerKeepsPercent: number }
interface Detail {
  canEdit: boolean
  partner: { id: string, name: string, slug: string }
  agreement: { rateBasis: string, commissionPercent: number | null, ratesFixedUntil: string | null, confirmationWindowHours: number, cancellationScale: Tier[], guestDataDays: number, ratesAreEstimates: boolean, status: string, signedOn: string | null }
  profile: { partnerType: string, whatsappContact: string | null, licenceExpiresOn: string | null, insuranceExpiresOn: string | null, payoutMethod: string | null, payoutRecipientRef: string | null, status: string } | null
  products: { id: string, name: string, status: string, netRatePesewas: number | null, guestPricePesewas: number | null, rateIsEstimate: boolean }[]
}

const { data, refresh, error } = await useFetch<Detail>(() => `/api/host/${slug.value}/partners/${id.value}`)
useHead({ title: computed(() => data.value ? `${data.value.partner.name} · Catalogue` : 'Partner') })

const f = reactive({
  name: '',
  rateBasis: 'net_rate', commissionPercent: null as number | null, ratesFixedUntil: '', confirmationWindowHours: 4,
  guestDataDays: 30, ratesAreEstimates: true, status: 'active', signedOn: '',
  scale: [] as Tier[],
  partnerType: 'other', whatsappContact: '', licenceExpiresOn: '', insuranceExpiresOn: '', payoutMethod: '' as string, payoutRecipientRef: '', profileStatus: 'onboarding'
})
watch(data, (d) => {
  if (!d) return
  Object.assign(f, {
    name: d.partner.name,
    rateBasis: d.agreement.rateBasis, commissionPercent: d.agreement.commissionPercent, ratesFixedUntil: d.agreement.ratesFixedUntil ?? '',
    confirmationWindowHours: d.agreement.confirmationWindowHours, guestDataDays: d.agreement.guestDataDays,
    ratesAreEstimates: d.agreement.ratesAreEstimates, status: d.agreement.status, signedOn: d.agreement.signedOn ?? '',
    scale: d.agreement.cancellationScale.map(t => ({ ...t })),
    partnerType: d.profile?.partnerType ?? 'other', whatsappContact: d.profile?.whatsappContact ?? '',
    licenceExpiresOn: d.profile?.licenceExpiresOn ?? '', insuranceExpiresOn: d.profile?.insuranceExpiresOn ?? '',
    payoutMethod: d.profile?.payoutMethod ?? '', payoutRecipientRef: d.profile?.payoutRecipientRef ?? '', profileStatus: d.profile?.status ?? 'onboarding'
  })
}, { immediate: true })

const canEdit = computed(() => !!data.value?.canEdit)
const saving = ref(false)
async function save() {
  saving.value = true
  try {
    await $fetch(`/api/host/${slug.value}/partners/${id.value}`, {
      method: 'PATCH',
      body: {
        name: f.name,
        agreement: {
          rateBasis: f.rateBasis, commissionPercent: f.rateBasis === 'commission' ? f.commissionPercent : null,
          ratesFixedUntil: f.ratesFixedUntil || null, confirmationWindowHours: f.confirmationWindowHours,
          cancellationScale: f.scale, guestDataDays: f.guestDataDays, ratesAreEstimates: f.ratesAreEstimates,
          status: f.status, signedOn: f.signedOn || null
        },
        profile: {
          partnerType: f.partnerType, whatsappContact: f.whatsappContact || null,
          licenceExpiresOn: f.licenceExpiresOn || null, insuranceExpiresOn: f.insuranceExpiresOn || null,
          payoutMethod: f.payoutMethod || null, payoutRecipientRef: f.payoutRecipientRef || null, status: f.profileStatus
        }
      }
    })
    await refresh()
    toast.add({ title: 'Saved', color: 'success' })
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.data?.statusMessage ?? 'Could not save', color: 'error' })
  } finally {
    saving.value = false
  }
}

const TYPE_ITEMS = [
  { label: 'Boat cruises', value: 'cruise' }, { label: 'Restaurant', value: 'restaurant' }, { label: 'Resort', value: 'resort' },
  { label: 'Lodge', value: 'lodge' }, { label: 'Driver / transport', value: 'driver' }, { label: 'Private cook', value: 'cook' }, { label: 'Other', value: 'other' }
]
const scaleLine = (t: Tier) => t.minDaysBefore === 0 ? `Under ${Math.min(...f.scale.filter(s => s.minDaysBefore > 0).map(s => s.minDaysBefore))} days` : `${t.minDaysBefore}+ days`
</script>

<template>
  <UDashboardPanel id="catalogue-partner">
    <template #header>
      <UDashboardNavbar :title="data?.partner.name ?? 'Partner'">
        <template #leading>
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" :to="`/admin/${slug}/catalogue?tab=partners`" aria-label="Back to partners" />
        </template>
        <template #right>
          <UButton v-if="canEdit" :loading="saving" label="Save" @click="save" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load the partner" :description="error.statusMessage || error.message" />
      <div v-else-if="data" class="grid gap-6 lg:grid-cols-2 max-w-6xl">
        <UCard>
          <template #header>
            <h2 class="font-semibold">Agreement</h2>
            <p class="text-sm text-muted">The one-page partner agreement and its Schedule A (D8, D9).</p>
          </template>
          <fieldset :disabled="!canEdit" class="space-y-4">
            <UFormField label="Business name"><UInput v-model="f.name" class="w-full" /></UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="How we pay">
                <USelect v-model="f.rateBasis" :items="[{ label: 'Net rate + our markup', value: 'net_rate' }, { label: 'Their price, we keep a commission', value: 'commission' }]" class="w-full" />
              </UFormField>
              <UFormField v-if="f.rateBasis === 'commission'" label="Commission (%)"><UInputNumber v-model="f.commissionPercent" :min="0" :max="100" class="w-full" /></UFormField>
              <UFormField label="Rates fixed until"><UInput v-model="f.ratesFixedUntil" type="date" class="w-full" /></UFormField>
              <UFormField label="Signed on"><UInput v-model="f.signedOn" type="date" class="w-full" /></UFormField>
              <UFormField label="Confirm requests within (hours)"><UInputNumber v-model="f.confirmationWindowHours" :min="1" :max="72" class="w-full" /></UFormField>
              <UFormField label="Keep guest details (days)"><UInputNumber v-model="f.guestDataDays" :min="1" :max="365" class="w-full" /></UFormField>
              <UFormField label="Agreement">
                <USelect v-model="f.status" :items="[{ label: 'Active', value: 'active' }, { label: 'Paused', value: 'paused' }, { label: 'Ended', value: 'ended' }]" class="w-full" />
              </UFormField>
            </div>
            <USwitch v-model="f.ratesAreEstimates" label="Rates are still estimates" description="Turn off when Build and Operations has the rates in writing." />

            <div>
              <p class="text-sm font-medium mb-2">What the partner keeps when a guest cancels</p>
              <div v-for="(t, i) in f.scale" :key="i" class="grid grid-cols-[1fr_6rem_6rem] items-center gap-2 mb-2 text-sm">
                <span class="text-muted">{{ scaleLine(t) }}</span>
                <UInputNumber v-model="t.minDaysBefore" :min="0" :max="365" aria-label="Days before" />
                <UInputNumber v-model="t.partnerKeepsPercent" :min="0" :max="100" aria-label="Partner keeps %" />
              </div>
              <p class="text-xs text-muted">Days before the date · % of the net rate the partner keeps. Guest refunds can never be more generous than this (D9).</p>
            </div>
          </fieldset>
        </UCard>

        <div class="space-y-6">
          <UCard>
            <template #header>
              <h2 class="font-semibold">Partner details</h2>
              <p class="text-sm text-muted">Business contacts only. Upload the licence and insurance in Files.</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="Type"><USelect v-model="f.partnerType" :items="TYPE_ITEMS" class="w-full" /></UFormField>
                <UFormField label="Status">
                  <USelect v-model="f.profileStatus" :items="[{ label: 'Onboarding', value: 'onboarding' }, { label: 'Active', value: 'active' }, { label: 'Paused', value: 'paused' }, { label: 'Ended', value: 'ended' }]" class="w-full" />
                </UFormField>
                <UFormField label="WhatsApp for notices" hint="Their business number"><UInput v-model="f.whatsappContact" type="tel" class="w-full" placeholder="024 123 4567" /></UFormField>
                <UFormField label="Payout method">
                  <USelect v-model="f.payoutMethod" :items="[{ label: 'Not set', value: '' }, { label: 'Mobile money', value: 'mobile_money' }, { label: 'Bank', value: 'bank' }]" class="w-full" />
                </UFormField>
                <UFormField label="Paystack recipient code" hint="RCP_… from System → Payments"><UInput v-model="f.payoutRecipientRef" class="w-full" /></UFormField>
                <UFormField label="Licence expires"><UInput v-model="f.licenceExpiresOn" type="date" class="w-full" /></UFormField>
                <UFormField label="Insurance expires"><UInput v-model="f.insuranceExpiresOn" type="date" class="w-full" /></UFormField>
              </div>
            </fieldset>
          </UCard>

          <UCard>
            <template #header><h2 class="font-semibold">Products</h2></template>
            <ul class="divide-y divide-default">
              <li v-for="p in data.products" :key="p.id">
                <NuxtLink :to="`/admin/${slug}/catalogue/products/${p.id}`" class="flex items-center justify-between gap-3 py-2 hover:underline">
                  <span>{{ p.name }}</span>
                  <span class="text-sm text-muted whitespace-nowrap">
                    {{ formatCedis(p.guestPricePesewas) ?? 'No price' }}
                    <UBadge v-if="p.rateIsEstimate && p.netRatePesewas != null" color="warning" variant="subtle" size="sm" class="ml-1">Estimate</UBadge>
                  </span>
                </NuxtLink>
              </li>
              <li v-if="!data.products.length" class="py-2 text-sm text-muted">No products yet.</li>
            </ul>
          </UCard>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
