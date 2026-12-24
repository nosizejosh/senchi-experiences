<script setup lang="ts">
/**
 * One listing (#138, D292): the partner writes it, saves as it goes, and
 * sends it to the host when nothing is missing. Read only while the host
 * reads it. docs/manual/34-your-experiences.md
 */
import { canEditListing, LISTING_BASES, LISTING_DESCRIPTION_MIN, LISTING_KINDS, LISTING_LIMITS as MAX, LISTING_WORDS, listingProblems, WEEKDAYS, type ListingDetails, type ListingKind, type ListingStatus } from '../../../../../../shared/utils/partnerListing'
import { cleanPhotos, MAX_PHOTOS } from '../../../../../../shared/utils/photos'
import { fetchProblem } from '../../../../../../../booking/shared/utils/staff'

interface Listing { id: string, kind: ListingKind, status: ListingStatus, details: ListingDetails, decisionNote: string | null, host: string, commission: boolean, commissionPercent: number | null, canEdit: boolean }

const route = useRoute()
const slug = computed(() => String(route.params.tenant_slug))
const base = computed(() => `/api/partner/${slug.value}/listings/${route.params.id}`)
const back = computed(() => `/admin/${slug.value}/partner/experiences`)
const toast = useToast()
const { data, error } = await useFetch<Listing>(() => base.value)

// Lists as lines and money in cedis while typing; the server gets the listing's own shape
const f = reactive({ name: '', description: '', kind: 'experience', priceBasis: 'per_person', price: undefined as number | undefined, included: '', excluded: '', meetingPoint: '', hours: undefined as number | undefined, minGuests: 1, maxGuests: undefined as number | undefined, noticeHours: 24, outdoors: false, days: [] as number[], times: '', places: undefined as number | undefined })
const photos = ref<ListingDetails['photos']>([])
function fill(d: ListingDetails) {
  Object.assign(f, {
    name: d.name, description: d.description, kind: d.kind, priceBasis: d.priceBasis, price: d.pricePesewas == null ? undefined : d.pricePesewas / 100, included: d.included.join('\n'), excluded: d.excluded.join('\n'),
    meetingPoint: d.meetingPoint, hours: d.durationMinutes == null ? undefined : d.durationMinutes / 60, minGuests: d.minGuests, maxGuests: d.maxGuests ?? undefined, noticeHours: d.noticeHours, outdoors: d.outdoors,
    days: [...d.days], times: d.times.join(', '), places: d.places ?? undefined
  })
  photos.value = [...d.photos]
}
if (data.value) fill(data.value.details)
const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean)
const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/
const typedTimes = computed(() => f.times.split(/[,\s]+/).filter(Boolean))
const badTime = computed(() => typedTimes.value.find(t => !TIME.test(t)))
const details = (): ListingDetails => ({
  name: f.name.trim(), description: f.description.trim(), kind: f.kind as ListingDetails['kind'], priceBasis: f.priceBasis as ListingDetails['priceBasis'], pricePesewas: f.price ? Math.round(f.price * 100) : null,
  included: lines(f.included), excluded: lines(f.excluded), meetingPoint: f.meetingPoint.trim(), durationMinutes: f.hours ? Math.round(f.hours * 60) : null, minGuests: f.minGuests || 1, maxGuests: f.maxGuests || null,
  noticeHours: f.noticeHours ?? 0, outdoors: f.outdoors, photos: photos.value, days: [...f.days].sort(), times: typedTimes.value.filter(t => TIME.test(t)).map(t => t.padStart(5, '0')), places: f.places || null
})

const editable = computed(() => !!data.value?.canEdit && canEditListing(data.value.status))
const w = computed(() => LISTING_WORDS[data.value?.status ?? 'draft'])
const isNew = computed(() => data.value?.kind === 'new')
const tried = ref(false)
const problems = computed(() => listingProblems(details(), data.value?.kind ?? 'new'))
const problem = (k: keyof ListingDetails) => tried.value ? problems.value.find(p => p.field === k)?.message : undefined
const toggleDay = (d: number, on: boolean) => { f.days = on ? [...new Set([...f.days, d])] : f.days.filter(x => x !== d) }

const photo = reactive({ src: '', alt: '' })
const photoProblem = ref('')
function addPhoto() {
  const checked = cleanPhotos([...photos.value, { ...photo }])
  if ('error' in checked) { photoProblem.value = checked.error; return }
  photos.value = checked.photos
  Object.assign(photo, { src: '', alt: '' })
  photoProblem.value = ''
}

const busy = ref<'' | 'save' | 'send' | 'back' | 'delete'>('')
const failed = ref('')
const declare = ref(false)
const deleting = ref(false)
async function run(what: typeof busy.value, fn: () => Promise<unknown>) {
  busy.value = what
  failed.value = ''
  try {
    await fn()
  }
  catch (e) {
    failed.value = fetchProblem(e).message
  }
  finally {
    busy.value = ''
  }
}
const put = async () => { Object.assign(data.value!, await $fetch(base.value, { method: 'PUT', body: details() })) }
const save = () => run('save', async () => {
  if (badTime.value) throw new Error(`"${badTime.value}" isn't a time. Write it like 09:30.`)
  await put()
  toast.add({ title: 'Saved', description: 'Send it when you\'re ready.', color: 'success' })
})
function send() {
  tried.value = true
  if (problems.value.length || badTime.value || !declare.value) return
  return run('send', async () => {
    await put()
    Object.assign(data.value!, await $fetch(`${base.value}/submit`, { method: 'POST', body: { declare: true } }))
    window.scrollTo({ top: 0 })
  })
}
const takeBack = () => run('back', async () => {
  Object.assign(data.value!, await $fetch(`${base.value}/withdraw`, { method: 'POST' }))
  declare.value = false
})
const remove = () => run('delete', async () => {
  await $fetch(base.value, { method: 'DELETE' })
  await navigateTo(back.value)
})
const items = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }))
</script>

<template>
  <UDashboardPanel id="partner-experience">
    <template #header>
      <UDashboardNavbar :title="isNew ? 'A new experience' : 'Change an experience'">
        <template #leading>
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" :to="back" aria-label="Back to your experiences" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'This isn\'t on your list' : 'Could not load it'" description="Go back to your experiences and open it again." />
      <div v-else-if="data" class="flex max-w-xl flex-col gap-6 pb-10">
        <section class="flex flex-col items-start gap-2">
          <UBadge :color="w.color" variant="subtle" :label="w.label" />
          <p class="text-sm text-muted">
            {{ w.text }} Your host is {{ data.host }}.
          </p>
          <div v-if="data.decisionNote && data.status !== 'submitted'" class="w-full rounded-lg bg-elevated p-4 text-sm">
            <p class="font-medium text-highlighted">
              {{ data.host }}'s note
            </p>
            <p class="whitespace-pre-line">
              {{ data.decisionNote }}
            </p>
          </div>
          <UButton v-if="data.status === 'submitted' && data.canEdit" label="Take it back" color="neutral" variant="outline" :loading="busy === 'back'" @click="takeBack" />
          <p v-if="!isNew && editable" class="text-sm text-muted">
            Guests keep seeing it as it is until your host accepts your change. To change its days or times, message your host.
          </p>
        </section>

        <form class="flex flex-col gap-5" @submit.prevent="send">
          <fieldset :disabled="!editable" class="flex flex-col gap-5">
            <UFormField label="What is it called?" name="name" :error="problem('name')">
              <UInput v-model="f.name" :maxlength="MAX.name" class="w-full" />
            </UFormField>
            <UFormField label="What do guests do?" name="description" :help="`At least ${LISTING_DESCRIPTION_MIN} characters. Start with the best part.`" :error="problem('description')">
              <UTextarea v-model="f.description" :rows="5" :maxlength="MAX.description" class="w-full" />
            </UFormField>
            <div v-if="isNew" class="grid gap-5 sm:grid-cols-2">
              <UFormField label="What kind is it?" name="kind">
                <USelect v-model="f.kind" :items="items(LISTING_KINDS)" :disabled="!editable" class="w-full" />
              </UFormField>
              <UFormField label="How do you charge?" name="price-basis">
                <USelect v-model="f.priceBasis" :items="items(LISTING_BASES)" :disabled="!editable" class="w-full" />
              </UFormField>
            </div>
            <UFormField :label="`Your price in cedis, ${f.priceBasis === 'group' ? 'for the group' : 'for each person'}`" name="price" :help="data.commission ? `What guests pay.${data.commissionPercent ? ` We keep ${data.commissionPercent}%.` : ''}` : 'What we pay you. Your host adds their part on top for guests.'" :error="problem('pricePesewas')">
              <UInputNumber v-model="f.price" :min="1" :max="1000000" :step="1" :step-snapping="false" :disabled="!editable" class="w-full" />
            </UFormField>
            <UFormField label="Where do guests meet you?" name="meeting-point" :error="problem('meetingPoint')">
              <UInput v-model="f.meetingPoint" :maxlength="MAX.meetingPoint" class="w-full" />
            </UFormField>
            <div class="grid gap-5 sm:grid-cols-2">
              <UFormField label="How many hours does it take?" name="hours" :error="problem('durationMinutes')">
                <UInputNumber v-model="f.hours" :min="0.25" :max="24" :step="0.25" :disabled="!editable" class="w-full" />
              </UFormField>
              <UFormField label="Hours' notice you need" name="notice">
                <UInputNumber v-model="f.noticeHours" :min="0" :max="MAX.noticeHours" :disabled="!editable" class="w-full" />
              </UFormField>
              <UFormField label="Fewest guests" name="min-guests">
                <UInputNumber v-model="f.minGuests" :min="1" :max="MAX.guests" :disabled="!editable" class="w-full" />
              </UFormField>
              <UFormField label="Most guests at once" name="max-guests" :error="problem('maxGuests')">
                <UInputNumber v-model="f.maxGuests" :min="1" :max="MAX.guests" :disabled="!editable" class="w-full" />
              </UFormField>
            </div>
            <template v-if="isNew">
              <UFormField label="Which days do you run it?" name="days" :error="problem('days')">
                <div class="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label="Days">
                  <UCheckbox v-for="d in [1, 2, 3, 4, 5, 6, 0]" :key="d" :model-value="f.days.includes(d)" :label="WEEKDAYS[d]" :disabled="!editable" @update:model-value="v => toggleDay(d, v === true)" />
                </div>
              </UFormField>
              <div class="grid gap-5 sm:grid-cols-2">
                <UFormField label="Start times" name="times" help="Like 09:00, 14:30" :error="badTime ? `&quot;${badTime}&quot; isn't a time. Write it like 09:30.` : problem('times')">
                  <UInput v-model="f.times" class="w-full" />
                </UFormField>
                <UFormField label="Guests you can take at each time" name="places" :error="problem('places')">
                  <UInputNumber v-model="f.places" :min="1" :max="MAX.places" :disabled="!editable" class="w-full" />
                </UFormField>
              </div>
            </template>
            <UFormField label="What's included?" name="included" help="One on each line">
              <UTextarea v-model="f.included" :rows="3" class="w-full" />
            </UFormField>
            <UFormField label="What isn't, or should they bring?" name="excluded" help="One on each line">
              <UTextarea v-model="f.excluded" :rows="2" class="w-full" />
            </UFormField>
            <UCheckbox v-model="f.outdoors" :disabled="!editable" label="It's outdoors, so rain can spoil it" />
            <section class="flex flex-col gap-3" aria-labelledby="photos">
              <h2 id="photos" class="text-sm font-medium">
                Photos
              </h2>
              <ul v-if="photos.length" class="flex flex-col gap-2">
                <li v-for="(p, i) in photos" :key="p.src" class="flex items-center gap-3 rounded-md border border-default p-2">
                  <img :src="p.src" alt="" class="size-14 shrink-0 rounded bg-elevated object-cover" loading="lazy">
                  <span class="min-w-0 flex-1 break-words text-sm">{{ p.alt }}</span>
                  <UButton v-if="editable" size="xs" color="neutral" variant="ghost" label="Remove" :aria-label="`Remove the photo: ${p.alt}`" @click="photos.splice(i, 1)" />
                </li>
              </ul>
              <template v-if="editable && photos.length < MAX_PHOTOS">
                <UFormField label="A photo's web link" name="photo-link" help="Starts with https://. No link? Send your photos to your host instead.">
                  <UInput v-model="photo.src" class="w-full" />
                </UFormField>
                <UFormField label="What the photo shows" name="photo-words" :error="photoProblem || undefined">
                  <UInput v-model="photo.alt" class="w-full" />
                </UFormField>
                <UButton label="Add the photo" color="neutral" variant="outline" class="w-fit" :disabled="!photo.src.trim()" @click="addPhoto" />
              </template>
            </section>
          </fieldset>

          <template v-if="editable">
            <UCheckbox v-model="declare" name="declare" label="This is right, and the price is mine" />
            <p v-if="tried && !declare" class="text-sm text-error">
              Tick this before you send it.
            </p>
            <p v-if="tried && problems.length" class="text-sm text-error" role="alert">
              {{ problems.length === 1 ? '1 answer needs' : `${problems.length} answers need` }} another look above.
            </p>
          </template>
          <p v-if="failed" class="text-sm text-error" role="alert">
            {{ failed }}
          </p>
          <div v-if="data.canEdit && data.status !== 'submitted'" class="flex flex-wrap gap-2">
            <template v-if="editable">
              <UButton type="submit" label="Send to your host" :loading="busy === 'send'" :disabled="!!busy && busy !== 'send'" />
              <UButton label="Save for later" color="neutral" variant="outline" :loading="busy === 'save'" :disabled="!!busy && busy !== 'save'" @click="save" />
            </template>
            <UButton v-if="!deleting && data.status !== 'accepted'" label="Delete" color="neutral" variant="ghost" @click="deleting = true" />
            <template v-else-if="deleting">
              <UButton label="Yes, delete what I wrote" color="error" variant="soft" :loading="busy === 'delete'" @click="remove" />
              <UButton label="Keep it" color="neutral" variant="ghost" @click="deleting = false" />
            </template>
          </div>
        </form>
      </div>
    </template>
  </UDashboardPanel>
</template>
