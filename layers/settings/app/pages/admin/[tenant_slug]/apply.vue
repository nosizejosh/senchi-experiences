<script setup lang="ts">
/**
 * A business's application to sell on the platform (#68, D291): what it sells,
 * where, its licence and who to talk to. Saved as it goes, sent to 82Brands
 * when nothing is missing, read only while it is being reviewed.
 * docs/manual/33-signing-up-to-sell.md
 */
import { ABOUT_MIN, APPLICATION_LIMITS as MAX, applicationProblems, applicationWords, canEditApplication, KIND_WORDS, type ApplicationKind, type ApplicationFields } from '../../../../../shared/shared/utils/orgApplication'
import type { CarApplication } from '../../../../../catalogue/app/components/FleetApply.vue'

type Application = CarApplication & { decidedAt: string | null }

const route = useRoute()
const slug = computed(() => String(route.params.tenant_slug))
const toast = useToast()
const { refresh: refreshProfile } = useOrgProfile()
const { data, error } = await useFetch<Application>('/api/org/application', { query: computed(() => ({ slug: slug.value })) })

const KEYS = ['kind', 'about', 'area', 'businessType', 'registrationNumber', 'licence', 'licenceFileId', 'contactName', 'contactPhone'] as const
const form = reactive({ kind: 'host' as ApplicationKind, about: '', area: '', businessType: undefined as 'person' | 'registered' | undefined, registrationNumber: '', licence: undefined as 'have' | 'applied' | 'none' | undefined, licenceFileId: undefined as string | undefined, contactName: '', contactPhone: '' })
const fill = (a: ApplicationFields) => {
  for (const k of KEYS) Object.assign(form, { [k]: a[k] ?? (['businessType', 'licence', 'licenceFileId'].includes(k) ? undefined : '') })
}
if (data.value) fill(data.value)
// A tour organiser's form is their page (#892)
if (data.value?.kind === 'organiser') await navigateTo('/organise', { external: true, replace: true })

const editable = computed(() => !!data.value?.canEdit && canEditApplication(data.value.status))
const w = computed(() => applicationWords(editable.value ? form.kind : data.value?.kind ?? 'host', data.value?.status ?? 'draft'))
/** Somebody with cars fills in their own, made for a phone (#1120) */
const isCars = computed(() => editable.value ? form.kind === 'rides' : data.value?.kind === 'rides')
const carStep = ref<'about' | 'cars' | 'left' | 'sent'>('about')
const KIND_ITEMS = computed(() => (['host', 'creator', ...(data.value?.ridesOpen || data.value?.kind === 'rides' ? ['rides' as const] : [])] as const).map(value => ({ value: value as ApplicationKind, label: KIND_WORDS[value].label, description: KIND_WORDS[value].text })))
const asFields = (): ApplicationFields => ({
  homeArea: null,
  reach: null,
  kind: form.kind,
  about: form.about.trim() || null,
  area: form.area.trim() || null,
  businessType: form.businessType ?? null,
  registrationNumber: form.registrationNumber.trim() || null,
  licence: form.licence ?? null,
  licenceFileId: form.licenceFileId ?? null,
  contactName: form.contactName.trim() || null,
  contactPhone: form.contactPhone.trim() || null
})
/** What a car owner is asked too: typed here, it is there when they choose that, and the other way round (#1120) */
const shared = () => { const { contactName, contactPhone, area, businessType, registrationNumber } = asFields(); return { contactName, contactPhone, area, businessType, registrationNumber } }
// What is missing shows once they try to send it, then keeps up as they type
const tried = ref(false)
const problems = computed(() => applicationProblems(asFields()))
const problem = (k: keyof ApplicationFields) => tried.value ? problems.value.find(p => p.field === k)?.message : undefined

const { data: files, refresh: refreshFiles } = await useFetch<{ files: { id: string, name: string }[] }>('/api/org/files', { query: computed(() => ({ slug: slug.value })), immediate: editable.value, default: () => ({ files: [] }) })
const fileItems = computed(() => files.value.files.map(f => ({ label: f.name, value: f.id })))

const busy = ref<'save' | 'send' | null>(null)
const declare = ref(false)
const failed = ref('')
async function save(quiet = false): Promise<boolean> {
  failed.value = ''
  if (!quiet) busy.value = 'save'
  try {
    data.value = { ...data.value!, ...await $fetch<Application>('/api/org/application', { method: 'PUT', body: { slug: slug.value, ...asFields() } }) }
    if (!quiet) toast.add({ title: 'Saved', description: 'Send it when you\'re ready.', color: 'success' })
    return true
  }
  catch (caught) {
    const e = asApiError(caught)
    failed.value = e?.data?.statusMessage ?? e?.message ?? 'Could not save. Try again.'
    return false
  }
  finally {
    if (!quiet) busy.value = null
  }
}
async function send() {
  tried.value = true
  if (problems.value.length || !declare.value) return
  busy.value = 'send'
  if (await save(true)) {
    try {
      data.value = { ...data.value!, ...await $fetch<Application>('/api/org/application/submit', { method: 'POST', body: { slug: slug.value, declare: true } }) }
      await refreshProfile()
      window.scrollTo({ top: 0 })
    }
    catch (caught) {
      const e = asApiError(caught)
      failed.value = e?.data?.statusMessage ?? e?.message ?? 'Could not send it. Try again.'
    }
  }
  busy.value = null
}
</script>

<template>
  <UDashboardPanel id="apply">
    <template #header>
      <UDashboardNavbar title="Your application">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" :color="error.statusCode === 404 ? 'neutral' : 'error'" variant="subtle" :title="error.statusCode === 404 ? 'This organisation has no application' : 'Could not load your application'" :description="error.statusCode === 404 ? '82Brands added it, so there is nothing to apply for.' : 'Reload the page to try again.'" />
      <div v-else-if="data" class="max-w-xl flex flex-col gap-6 pb-10">
        <section class="flex flex-col items-start gap-2">
          <UBadge :color="w.color" variant="subtle" :label="w.label" />
          <h1 class="text-xl font-semibold text-highlighted">
            {{ w.title }}
          </h1>
          <p class="text-sm text-muted">
            {{ w.text }}
          </p>
          <div v-if="data.decisionNote" class="w-full rounded-lg bg-elevated p-4 text-sm">
            <p class="font-medium text-highlighted">
              Our note
            </p>
            <p class="whitespace-pre-line">
              {{ data.decisionNote }}
            </p>
          </div>
          <p v-if="isCars && !data.ridesOpen && data.status === 'submitted'" class="text-sm text-muted">
            We aren't taking on car owners just now, so papers can't be added either.
          </p>
          <p v-if="!data.canEdit && canEditApplication(data.status)" class="text-sm text-muted">
            Your owners and admins can fill this in and send it.
          </p>
        </section>

        <p v-if="!isCars && editable && data.cars?.count" class="rounded-lg bg-elevated p-4 text-sm">
          The {{ data.cars.count === 1 ? 'car' : `${data.cars.count} cars` }} you listed {{ data.cars.count === 1 ? 'stays' : 'stay' }} on your list. 82Brands reads {{ data.cars.count === 1 ? 'it' : 'them' }} only if you apply with <b>Cars for hire</b>.
        </p>
        <UFormField v-if="!isCars || (editable && carStep === 'about')" name="kind">
          <URadioGroup v-model="form.kind" legend="What will you sell?" :disabled="!editable" :items="KIND_ITEMS" variant="card" size="lg" />
          <p class="mt-2 text-sm text-muted">
            Bringing the people, not the experience? <NuxtLink to="/organise" external class="font-medium text-primary underline">Organise group trips</NuxtLink> instead.
          </p>
        </UFormField>

        <FleetApply v-if="isCars" v-model:step="carStep" :slug="slug" :application="data" :typed="shared()" @typed="x => Object.assign(form, { ...x, businessType: x.businessType ?? undefined, contactName: x.contactName ?? '', contactPhone: x.contactPhone ?? '', area: x.area ?? '', registrationNumber: x.registrationNumber ?? '' })" @saved="x => { data = { ...data!, ...x }; if (x.status !== 'draft') refreshProfile() }" />
        <form v-else class="flex flex-col gap-5" @submit.prevent="send">
          <fieldset :disabled="!editable" class="flex flex-col gap-5">
            <UFormField :label="form.kind === 'creator' ? 'What do you guide, cook or make?' : 'What would you like to sell?'" name="about" :help="`At least ${ABOUT_MIN} characters. What guests do, how many at a time, and how long you've done it.`" :error="problem('about')">
              <UTextarea v-model="form.about" :rows="5" :maxlength="MAX.about" class="w-full" />
            </UFormField>
            <UFormField label="Where?" name="area" help="Town and region" :error="problem('area')">
              <UInput v-model="form.area" :maxlength="MAX.area" class="w-full" />
            </UFormField>
            <UFormField label="Are you a registered business?" name="business-type" :error="problem('businessType')">
              <URadioGroup v-model="form.businessType" :disabled="!editable" :items="[{ label: 'Yes, registered in Ghana', value: 'registered' }, { label: 'No, I sell under my own name', value: 'person' }]" />
            </UFormField>
            <UFormField v-if="form.businessType === 'registered'" label="Registration number" name="registration-number" :error="problem('registrationNumber')">
              <UInput v-model="form.registrationNumber" :maxlength="MAX.registrationNumber" autocomplete="off" class="w-full" />
            </UFormField>
            <UFormField label="Do you have a Ghana Tourism Authority licence?" name="licence" :help="form.kind === 'creator' ? 'Tour guides need one. If you cook or make things, you may not.' : undefined" :error="problem('licence')">
              <URadioGroup v-model="form.licence" :disabled="!editable" :items="[{ label: 'Yes', value: 'have' }, { label: 'I\'ve applied', value: 'applied' }, { label: 'No', value: 'none' }]" />
            </UFormField>
            <UFormField v-if="form.licence === 'have'" label="The licence" name="licence-file" :error="problem('licenceFileId')">
              <template v-if="editable">
                <div class="flex flex-wrap items-center gap-2">
                  <USelect v-model="form.licenceFileId" :items="fileItems" :disabled="!fileItems.length" :placeholder="fileItems.length ? 'Choose from your Files' : 'No files yet'" class="w-64" />
                  <UButton :to="`/admin/${slug}/files`" target="_blank" label="Upload in Files" color="neutral" variant="outline" />
                  <UButton label="Look again" color="neutral" variant="ghost" @click="() => refreshFiles()" />
                </div>
              </template>
              <p v-else class="text-sm">
                Sent with your application.
              </p>
            </UFormField>
            <UFormField label="Who should we talk to?" name="contact-name" :error="problem('contactName')">
              <UInput v-model="form.contactName" :maxlength="MAX.contactName" autocomplete="name" class="w-full" />
            </UFormField>
            <UFormField label="Their phone number" name="contact-phone" help="We ring everyone before they can sell. Guests never see this." :error="problem('contactPhone')">
              <UInput v-model="form.contactPhone" type="tel" :maxlength="MAX.contactPhone" autocomplete="tel" class="w-full" />
            </UFormField>
          </fieldset>

          <template v-if="editable">
            <UCheckbox v-model="declare" name="declare" label="What I've written is true, and I may act for this business" />
            <p v-if="tried && !declare" class="text-sm text-error">
              Tick this before you send it.
            </p>
            <p v-if="tried && problems.length" class="text-sm text-error" role="alert">
              {{ problems.length === 1 ? '1 answer is' : `${problems.length} answers are` }} missing above.
            </p>
            <p v-if="failed" class="text-sm text-error" role="alert">
              {{ failed }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton type="submit" label="Send to 82Brands" :loading="busy === 'send'" :disabled="busy === 'save'" />
              <UButton label="Save for later" color="neutral" variant="outline" :loading="busy === 'save'" :disabled="busy === 'send'" @click="() => save()" />
            </div>
          </template>
        </form>
      </div>
    </template>
  </UDashboardPanel>
</template>
