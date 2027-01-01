<script setup lang="ts">
/**
 * One partner (#28): the agreement terms (D8, D9) and the partner's
 * operating details, kept by the host in Phase 0 because partners don't sign
 * in yet. Payout details are a Paystack recipient code only.
 */
import type { PartnerAnswer } from '~~/layers/catalogue/app/components/PartnerAnswerHours.vue'
import type { PartnerPaper } from '~~/layers/catalogue/app/components/PartnerPaperRule.vue'
import { stepKept, PERCENT_RULES, percentBounds, percentLimits, type PercentKind, type PercentRules } from '~~/layers/catalogue/shared/utils/percentRules'

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const id = computed(() => route.params.id as string)
const toast = useToast()

interface Tier { minDaysBefore: number, partnerKeepsPercent: number }
interface Detail {
  canEdit: boolean
  partner: { id: string, name: string, slug: string }
  agreement: { rateBasis: string, commissionPercent: number | null, ratesFixedUntil: string | null, cancellationScale: Tier[], guestDataDays: number, ratesAreEstimates: boolean, status: string, signedOn: string | null }
  paper: PartnerPaper
  answer: PartnerAnswer
  percents: PercentRules
  profile: { partnerType: string, whatsappContact: string | null, licenceExpiresOn: string | null, insuranceExpiresOn: string | null, payoutSet: boolean, payoutHint: string | null, status: string } | null
  products: { id: string, name: string, status: string, netRatePesewas: number | null, guestPricePesewas: number | null, rateIsEstimate: boolean, requiredChecks: string[] }[]
  checks: PartnerCheckRow[]
  checkKinds: { kind: string, label: string, needsFile: boolean, line: string }[]
}
interface PartnerCheckRow { id: string, kind: string, checkedOn: string, expiresOn: string, note: string | null, fileId: string | null, fileName: string | null, fileDestroyed?: boolean, checkedBy: string | null, archivedAt: string | null, status: 'valid' | 'expiring' | 'expired' | 'archived' }

const { data, refresh, error } = await useFetch<Detail>(() => `/api/host/${slug.value}/partners/${id.value}`)
useHead({ title: computed(() => data.value ? `${data.value.partner.name} · Catalogue` : 'Partner') })

const f = reactive({
  name: '',
  rateBasis: 'net_rate', commissionPercent: null as number | null, ratesFixedUntil: '',
  guestDataDays: 30, ratesAreEstimates: true, status: 'active', signedOn: '', copyId: '',
  scale: [] as Tier[],
  partnerType: 'other', whatsappContact: '', profileStatus: 'onboarding'
})
/** The time to answer is saved on its own (#677): reading it back keeps what's typed in the form */
let keepForm = false
/** The day a paper agreement was signed, as this form was filled with it */
const dayOpened = ref('')
/** …and its photo or scan (#1436) */
const copyOpened = ref('')
/** …and its type, which another page may have put right since */
const kindOpened = ref('')
async function hoursSaved() {
  keepForm = true
  await refresh()
  await nextTick()
  keepForm = false
}
watch(data, (d) => {
  if (!d || keepForm) return
  dayOpened.value = d.agreement.signedOn ?? ''
  copyOpened.value = d.paper.copy?.id ?? ''
  kindOpened.value = d.profile?.partnerType ?? ''
  Object.assign(f, {
    name: d.partner.name,
    rateBasis: d.agreement.rateBasis, commissionPercent: d.agreement.commissionPercent, ratesFixedUntil: d.agreement.ratesFixedUntil ?? '',
    guestDataDays: d.agreement.guestDataDays,
    ratesAreEstimates: d.agreement.ratesAreEstimates, status: d.agreement.status, signedOn: d.agreement.signedOn ?? '', copyId: d.paper.copy?.id ?? '',
    scale: d.agreement.cancellationScale.map(t => ({ ...t })),
    partnerType: d.profile?.partnerType ?? 'other', whatsappContact: d.profile?.whatsappContact ?? '',
    profileStatus: d.profile?.status ?? 'onboarding'
  })
}, { immediate: true })

const canEdit = computed(() => !!data.value?.canEdit)
// System → Bookings' bounds (#1084). A percent agreed before they changed stays typed: the box never pulls it inside them
const limits = (kind: PercentKind, ...had: Array<number | null | undefined>) => percentLimits(kind, data.value?.percents ?? PERCENT_RULES.defaults, had)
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
          ratesFixedUntil: f.ratesFixedUntil || null,
          cancellationScale: f.scale, guestDataDays: f.guestDataDays, ratesAreEstimates: f.ratesAreEstimates,
          status: f.status,
          // Only when it was changed here: somebody may have put it there since this page opened
          ...(f.signedOn !== dayOpened.value ? { signedOn: f.signedOn || null } : {}),
          ...(f.copyId !== copyOpened.value ? { agreementFileId: f.copyId || null } : {})
        },
        profile: {
          ...(f.partnerType !== kindOpened.value ? { partnerType: f.partnerType } : {}), whatsappContact: f.whatsappContact || null,
          status: f.profileStatus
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

// Licences and checks (#136, D166): what guests are told comes from each kind's own sentence
const today = new Date().toISOString().slice(0, 10)
const yearOn = (iso: string) => `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`
const NO_FILE = 'none'
const c = reactive({ kind: '', checkedOn: today, expiresOn: yearOn(today), fileId: NO_FILE as string, note: '' })
const kindItems = computed(() => (data.value?.checkKinds ?? []).map(k => ({ label: k.label, value: k.kind })))
const chosenKind = computed(() => data.value?.checkKinds.find(k => k.kind === c.kind))
const { data: orgFiles, refresh: refreshFiles } = await useFetch<{ files: { id: string, name: string }[] }>('/api/org/files', { query: { slug }, immediate: !!data.value?.canEdit, default: () => ({ files: [] }) })
const fileItems = computed(() => [{ label: 'No document', value: NO_FILE }, ...(orgFiles.value?.files ?? []).map(x => ({ label: x.name, value: x.id }))])
const current = computed(() => (data.value?.checks ?? []).filter(x => x.status !== 'archived'))
const archived = computed(() => (data.value?.checks ?? []).filter(x => x.status === 'archived'))
const kindLabel = (k: string) => data.value?.checkKinds.find(x => x.kind === k)?.label ?? k
const STATUS: Record<string, { label: string, color: 'success' | 'warning' | 'error' | 'neutral' }> = {
  valid: { label: 'In date', color: 'success' }, expiring: { label: 'Runs out soon', color: 'warning' }, expired: { label: 'Ran out', color: 'error' }, archived: { label: 'Archived', color: 'neutral' }
}
const shortDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const fileUrl = (id: string) => `/api/org/files/${id}?slug=${encodeURIComponent(slug.value)}`
const adding = ref(false)
async function addCheck() {
  adding.value = true
  try {
    await $fetch(`/api/host/${slug.value}/partners/${id.value}/checks`, {
      method: 'POST',
      body: { kind: c.kind, checkedOn: c.checkedOn, expiresOn: c.expiresOn, fileId: c.fileId === NO_FILE ? null : c.fileId, note: c.note.trim() || null }
    })
    toast.add({ title: `${kindLabel(c.kind)} recorded`, color: 'success' })
    Object.assign(c, { kind: '', checkedOn: today, expiresOn: yearOn(today), fileId: NO_FILE, note: '' })
    await refresh()
  } catch (caught) {
    toast.add({ title: 'Could not record the check', description: asApiError(caught).statusMessage, color: 'error' })
  } finally {
    adding.value = false
  }
}
const archiving = ref<PartnerCheckRow | null>(null)
const archiveOpen = computed({ get: () => !!archiving.value, set: (v) => { if (!v) archiving.value = null } })
async function archiveCheck() {
  const row = archiving.value
  if (!row) return
  try {
    const res = await $fetch<{ unpublished: string[] }>(`/api/host/${slug.value}/partners/${id.value}/checks/${row.id}`, { method: 'DELETE' })
    archiving.value = null
    toast.add({ title: 'Check archived', description: res.unpublished.length ? `Taken off sale: ${res.unpublished.join(', ')}` : undefined, color: res.unpublished.length ? 'warning' : 'success' })
    await refresh()
  } catch (caught) {
    toast.add({ title: 'Could not archive it', description: asApiError(caught).statusMessage, color: 'error' })
  }
}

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
              <UFormField v-if="f.rateBasis === 'commission'" label="Commission (%)" :help="`Whole percents, ${percentBounds('commission', data?.percents ?? PERCENT_RULES.defaults).join(' to ')}`"><UInputNumber v-model="f.commissionPercent" :step-snapping="false" :min="limits('commission', data?.agreement.commissionPercent)[0]" :max="limits('commission', data?.agreement.commissionPercent)[1]" class="w-full" /></UFormField>
              <UFormField label="Rates fixed until"><UInput v-model="f.ratesFixedUntil" type="date" class="w-full" /></UFormField>
              <UFormField label="Signed on" help="The day a paper agreement was signed. Changing it needs two-step sign-in."><UInput v-model="f.signedOn" type="date" :max="today" class="w-full" /></UFormField>
              <PartnerPaperCopy v-if="canEdit" v-model="f.copyId" :slug="slug" :needed="data.paper.needed" :files="orgFiles.files" :kept="data.paper.copy" :day="!!f.signedOn" :changed="f.signedOn !== dayOpened || f.copyId !== copyOpened" :disabled="!canEdit" @added="refreshFiles()" />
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
                <UInputNumber v-model="t.partnerKeepsPercent" :min="0" :max="limits('keeps', ...stepKept(data?.agreement.cancellationScale, t.minDaysBefore))[1]" :step-snapping="false" aria-label="Partner keeps %" />
              </div>
              <p class="text-xs text-muted">Days before the date · whole % of the net rate the partner keeps{{ data && data.percents.keepsMost < 100 ? `, ${data.percents.keepsMost}% at most` : '' }}. Guest refunds can never be more generous than this (D9).</p>
            </div>
          </fieldset>
        </UCard>

        <div class="space-y-6">
          <UCard>
            <template #header>
              <h2 class="font-semibold">Partner details</h2>
              <p class="text-sm text-muted">Business contacts only. Licences and insurance go under Licences and checks.</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="Type"><USelect v-model="f.partnerType" :items="PARTNER_TYPE_ITEMS" class="w-full" /></UFormField>
                <UFormField label="Status">
                  <USelect v-model="f.profileStatus" :items="[{ label: 'Onboarding', value: 'onboarding' }, { label: 'Active', value: 'active' }, { label: 'Paused', value: 'paused' }, { label: 'Ended', value: 'ended' }]" class="w-full" />
                </UFormField>
                <UFormField label="WhatsApp for notices" hint="Their business number"><UInput v-model="f.whatsappContact" type="tel" class="w-full" placeholder="024 123 4567" /></UFormField>
                <!-- Read only (#67, D290): the partner sets it under Your money, or a sys-admin on Payouts -->
                <div class="text-sm">
                  <p class="font-medium">Paid to</p>
                  <p class="text-muted">{{ data?.profile?.payoutSet ? data.profile.payoutHint ?? 'Mobile money, registered' : 'Not set yet' }}. Set by the partner, or on Payouts.</p>
                </div>
              </div>
            </fieldset>
          </UCard>

          <PartnerPaperRule v-if="data.paper.exception" :slug="slug" :partner-id="id" :paper="data.paper.exception" :kind="data.profile?.partnerType ?? null" @saved="hoursSaved" />

          <PartnerAnswerHours :slug="slug" :partner-id="id" :answer="data.answer" @saved="hoursSaved" />

          <!-- Licences and checks (#136, D166) -->
          <UCard id="checks">
            <template #header>
              <h2 class="font-semibold">Licences and checks</h2>
              <p class="text-sm text-muted">What you've seen for this partner, with when it runs out. Guests see each one's own sentence while it's in date; a product that needs one stops selling once it runs out.</p>
            </template>
            <ul v-if="current.length" class="divide-y divide-default">
              <li v-for="x in current" :key="x.id" class="flex items-start gap-3 py-2.5">
                <div class="min-w-0 flex-1">
                  <p class="font-medium">{{ kindLabel(x.kind) }}</p>
                  <p class="text-sm text-muted">
                    Checked {{ shortDay(x.checkedOn) }}<template v-if="x.checkedBy"> by {{ x.checkedBy }}</template> · runs out {{ shortDay(x.expiresOn) }}
                  </p>
                  <p v-if="x.fileId && x.fileDestroyed" class="text-sm text-muted">The document was destroyed.</p>
                  <p v-else-if="x.fileId" class="text-sm"><a :href="fileUrl(x.fileId)" target="_blank" rel="noopener" class="text-primary hover:underline">{{ x.fileName ?? 'Document' }}</a></p>
                  <p v-if="x.note" class="text-sm text-muted">{{ x.note }}</p>
                </div>
                <UBadge :color="STATUS[x.status]!.color" variant="subtle" size="sm">{{ STATUS[x.status]!.label }}</UBadge>
                <UButton v-if="canEdit" icon="i-lucide-archive" color="neutral" variant="ghost" size="xs" :aria-label="`Archive ${kindLabel(x.kind)}`" @click="archiving = x" />
              </li>
            </ul>
            <p v-else class="text-sm text-muted">None recorded yet.</p>

            <form v-if="canEdit" class="mt-4 space-y-3 border-t border-default pt-4" @submit.prevent="addCheck">
              <p class="text-sm font-medium">Record a check</p>
              <UFormField label="What"><USelect v-model="c.kind" :items="kindItems" placeholder="Choose" class="w-full" /></UFormField>
              <p v-if="chosenKind" class="text-xs text-muted">Guests will read: "{{ chosenKind.line }}"</p>
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="Checked on"><UInput v-model="c.checkedOn" type="date" :max="today" class="w-full" /></UFormField>
                <UFormField label="Runs out on" :hint="chosenKind && !chosenKind.needsFile ? 'When to check again' : undefined"><UInput v-model="c.expiresOn" type="date" :min="c.checkedOn" class="w-full" /></UFormField>
              </div>
              <UFormField :label="chosenKind?.needsFile ? 'Document (from Files)' : 'Document (optional)'" :hint="!orgFiles?.files.length ? 'Add it in Files first' : undefined">
                <USelect v-model="c.fileId" :items="fileItems" class="w-full" />
              </UFormField>
              <UFormField label="Note (staff only)" hint="No ID or card numbers">
                <UInput v-model="c.note" maxlength="300" class="w-full" />
              </UFormField>
              <UButton type="submit" :loading="adding" :disabled="!c.kind || !c.checkedOn || !c.expiresOn || (chosenKind?.needsFile && c.fileId === NO_FILE)" label="Record" />
            </form>

            <details v-if="archived.length" class="mt-4 text-sm">
              <summary class="cursor-pointer text-muted">Archived ({{ archived.length }})</summary>
              <ul class="mt-2 space-y-1 text-muted">
                <li v-for="x in archived" :key="x.id">{{ kindLabel(x.kind) }}: checked {{ shortDay(x.checkedOn) }}, ran to {{ shortDay(x.expiresOn) }}</li>
              </ul>
            </details>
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

  <UModal v-model:open="archiveOpen" title="Archive this check?" description="It stays in the history but no longer counts. A product that needs it comes off sale now.">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Keep it" color="neutral" variant="ghost" @click="archiving = null" />
        <UButton label="Archive" color="error" @click="archiveCheck" />
      </div>
    </template>
  </UModal>
</template>
