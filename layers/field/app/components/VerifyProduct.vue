<script setup lang="ts">
/** The draft product (#1106, D456): the pack's own price, days and words, with what only the test could say. By the partner's listing path (D292), or one that is in Catalogue already */
import { LISTING_DESCRIPTION_MIN, LISTING_LIMITS } from '../../../catalogue/shared/utils/partnerListing'
import { packGateWords, rateWords } from '../../shared/utils/packs'
import { listingRates } from '../../shared/utils/verify'
import type { ListingDraft } from '../../shared/utils/packReading'
import { photoChoiceProblem, type PhotoChoice } from '../../shared/utils/verifyPhotos'
import type { VerifyPage } from '../../server/utils/verify'

const props = defineProps<{ page: VerifyPage }>()
const { send, busy } = useVerifySend()
const route = useRoute()
const l = computed(() => props.page.listing)
const agreements = computed(() => (l.value?.agreements ?? []).map(a => ({ value: a.id, label: `${a.partner}, for ${a.host}` })))
const agreement = ref<string>()
const rates = computed(() => listingRates(props.page.pack).map(r => ({ value: r.at, label: `${r.label}: ${rateWords(r)}` })))
const form = reactive({ name: props.page.name, description: '', rate: rates.value[0]?.value, excluded: '', alsoIncluded: '', bring: '', groups: 1, meetingPoint: packGateWords(props.page.pack) ?? props.page.pack.meetingNote ?? '', hours: undefined as number | undefined, minGuests: 1, maxGuests: props.page.pack.places ?? undefined as number | undefined, times: '', outdoors: props.page.pack.outing !== 'neither' })
const times = computed(() => form.times.split(/[\s,;]+/).filter(Boolean).map(t => t.replace(/^(\d):/, '0$1:')))
const badTime = computed(() => times.value.find(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)))
const existing = ref(false)
const perGroup = computed(() => props.page.pack.rates[form.rate ?? -1]?.basis === 'group')
const deal = computed(() => l.value?.agreements.find(a => a.id === agreement.value))
/** What the pack's price becomes: a scout writes down what a guest pays them today */
const priceMeans = computed(() => !deal.value ? 'What a guest pays them today, as in the pack.' : deal.value.commission ? 'Guests pay this, and our commission comes out of it.' : 'It goes in as an estimate of their rate to us, until you have that in writing. Guests pay our markup on top.')
/** What stops a draft whatever is filled in */
const stopped = computed(() => l.value?.no ?? l.value?.gaps ?? l.value?.atlas?.why ?? null)
const products = computed(() => (l.value?.products ?? []).filter(p => p.partnershipId === agreement.value).map(p => ({ value: p.id, label: p.name })))
const productId = ref<string>()
watch(agreement, () => { productId.value = undefined })
const byLine = (v: string) => v.split('\n').map(x => x.trim()).filter(Boolean)
const wording = () => JSON.stringify([form.name, form.description, form.alsoIncluded, form.bring])
/** The four parts as they were before anyone typed in them, or as the last draft left them */
const untouched = ref(wording())
const typed = computed(() => wording() !== untouched.value)
/** The desk's words, in the form to be changed: all four parts, so nothing of an earlier draft is left among them */
function use(d: ListingDraft) {
  form.name = d.title.slice(0, LISTING_LIMITS.name) || props.page.name
  form.description = d.what.slice(0, LISTING_LIMITS.description)
  form.alsoIncluded = d.included.join('\n')
  form.bring = d.bring.join('\n')
  untouched.value = wording()
}
const byHand = computed(() => !!stopped.value || existing.value)
/** Photos of the pack's to go on it (#1266) */
const photos = ref<PhotoChoice[]>([])
const tried = ref(false)
const wrongPhotos = () => { tried.value = true; return !!props.page.offer && !!photoChoiceProblem(photos.value, props.page.offer.photos, props.page.offer.most) }
/** What became of them, in a sentence */
function photosSaid(put: unknown): string {
  const { on, missed } = put as { on: number, missed: Array<{ id: string | null, why: string }> }
  if (!missed.length) return `${on} ${on === 1 ? 'photo is' : 'photos are'} on it`
  const which = (id: string | null) => props.page.offer?.photos.findIndex(p => p.id === id) ?? -1
  return `No photo went on. ${missed.map(m => which(m.id) < 0 ? m.why : `Photo ${which(m.id) + 1}: ${m.why}`).join(' ')}`
}
const putOn = () => { if (!wrongPhotos()) send('photos', 'photos', { method: 'POST', body: { photos: photos.value } }, answer => photosSaid(answer)) }
const make = () => { if (byHand.value || !wrongPhotos()) save() }
const save = () => send('product', 'product', { method: 'POST', body: byHand.value
  ? { productId: productId.value }
  : { partnershipId: agreement.value, name: form.name, description: form.description, rate: form.rate, groups: form.groups || 1, excluded: byLine(form.excluded), alsoIncluded: byLine(form.alsoIncluded), bring: byLine(form.bring), meetingPoint: form.meetingPoint, durationMinutes: form.hours ? Math.round(form.hours * 60) : null, minGuests: form.minGuests || 1, maxGuests: form.maxGuests || null, times: times.value, outdoors: form.outdoors, photos: photos.value }
}, answer => !byHand.value ? `The draft product is in Catalogue${answer.photos ? `. ${photosSaid(answer.photos)}` : ''}` : answer.tied ? 'This is its product now' : 'This is its product now. The atlas has the product under another entry: merge the two there')
</script>

<template>
  <UCard v-if="page.listed">
    <template #header><h2 class="font-semibold text-highlighted">In Catalogue</h2></template>
    <p v-if="page.product">{{ page.product.name }}, {{ page.product.status === 'published' ? 'on sale' : 'not on sale yet' }}. <ULink :to="`/admin/${page.product.host}/catalogue/products/${page.product.id}`" class="underline">Open it</ULink></p>
    <p v-else class="text-muted">Its product was deleted since.</p>
    <form v-if="page.offer?.photos.length" class="mt-4 space-y-4" @submit.prevent="putOn">
      <VerifyPhotos v-model="photos" :offer="page.offer" :name="page.name" :tried="tried" />
      <UButton type="submit" label="Put them on the draft" :disabled="!photos.length" :loading="busy === 'photos'" />
    </form>
  </UCard>

  <UCard v-else-if="l">
    <template #header><h2 class="font-semibold text-highlighted">Make the draft product</h2><p class="text-sm text-muted">Both checks passed. Guests can't see a draft. It goes on sale from Catalogue once the rate is in writing, the terms are on file and any papers are in.</p></template>
    <div class="space-y-4">
      <p v-if="!agreements.length" class="text-highlighted">No partner has an agreement yet. Add this one in <ULink :to="`/admin/${route.params.tenant_slug}/system/organizations`" class="underline">System → Organisations</ULink> first. The pack waits here.</p>
      <template v-else>
        <UFormField label="The partner's agreement" help="Not there? Add the partner in System → Organisations first."><USelectMenu v-model="agreement" :items="agreements" value-key="value" placeholder="Choose" class="w-full" /></UFormField>
        <UAlert v-if="stopped" color="neutral" variant="subtle" :title="stopped" />
        <UCheckbox v-else v-model="existing" label="It is in Catalogue already" />
        <UFormField v-if="byHand" label="Its product"><USelectMenu v-model="productId" :items="products" value-key="value" :disabled="!agreement" :placeholder="!agreement ? 'Choose the agreement first' : products.length ? 'Choose' : 'None under this agreement'" class="w-full" /></UFormField>
        <VerifyDraft v-if="!byHand" :page="page" :typed="typed" @use="use" />
        <form v-if="!byHand" id="product-form" class="grid gap-4 sm:grid-cols-2" @submit.prevent="make">
          <UFormField label="Name" class="sm:col-span-2"><UInput v-model="form.name" :maxlength="LISTING_LIMITS.name" class="w-full" /></UFormField>
          <UFormField label="What guests do" :help="`At least ${LISTING_DESCRIPTION_MIN} characters. Only what you saw or they said.`" class="sm:col-span-2"><UTextarea v-model="form.description" :rows="4" autoresize :maxlength="LISTING_LIMITS.description" class="w-full" /></UFormField>
          <UFormField label="Which price" :help="priceMeans"><USelect v-model="form.rate" :items="rates" class="w-full" /></UFormField>
          <UFormField label="How many hours it takes"><UInputNumber v-model="form.hours" :min="0.25" :max="336" :step="0.25" :step-snapping="false" class="w-full" /></UFormField>
          <UFormField label="Start times" help="Like 09:00, 14:30." :error="badTime ? `${badTime} isn't a time. Write it like 09:00.` : undefined"><UInput v-model="form.times" class="w-full" /></UFormField>
          <UFormField label="Where guests meet them"><UInput v-model="form.meetingPoint" :maxlength="LISTING_LIMITS.meetingPoint" class="w-full" /></UFormField>
          <UFormField label="Fewest guests in a booking"><UInputNumber v-model="form.minGuests" :min="1" :max="LISTING_LIMITS.guests" class="w-full" /></UFormField>
          <UFormField label="Most guests in a booking"><UInputNumber v-model="form.maxGuests" :min="1" :max="LISTING_LIMITS.guests" class="w-full" /></UFormField>
          <UFormField v-if="perGroup" label="Groups they take at each start time" help="The pack counts people. One boat is one group."><UInputNumber v-model="form.groups" :min="1" :max="LISTING_LIMITS.places" class="w-full" /></UFormField>
          <UFormField label="Also included" :help="`One on each line, beside the pack's own: ${page.pack.included.join(', ')}.`"><UTextarea v-model="form.alsoIncluded" :rows="2" autoresize class="w-full" /></UFormField>
          <UFormField label="What to bring" help="One on each line. It goes at the end of what guests do."><UTextarea v-model="form.bring" :rows="2" autoresize class="w-full" /></UFormField>
          <UFormField label="Not included" help="One on each line." class="sm:col-span-2"><UTextarea v-model="form.excluded" :rows="2" autoresize class="w-full" /></UFormField>
          <USwitch v-model="form.outdoors" label="Outdoors" description="Rain can move it." class="sm:col-span-2" />
        </form>
        <VerifyPhotos v-if="!byHand && page.offer" v-model="photos" :offer="page.offer" :name="page.name" :tried="tried" />
      </template>
    </div>
    <template v-if="agreements.length" #footer>
      <UButton v-if="byHand" label="This is its product" :disabled="!productId" :loading="busy === 'product'" @click="make" />
      <UButton v-else type="submit" form="product-form" label="Make the draft" :disabled="!agreement || form.rate == null || !!badTime" :loading="busy === 'product'" />
    </template>
  </UCard>
</template>
