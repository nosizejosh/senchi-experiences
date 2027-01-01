<script setup lang="ts">
/**
 * One car (#1118, D527, D528): a new one in two short steps, what it is and
 * then its price; after that its papers, photos, whether it is on the road,
 * and the same two forms to change it. docs/manual/97-your-cars.md
 */
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { LISTING_PHOTO_ACCEPT, LISTING_PHOTO_MAX_BYTES, LISTING_PHOTO_WORDS } from '../../../../../shared/utils/listingPhoto'
import { BIG_BAGS_MOST, type VehicleInput, type VehicleProblem } from '../../../../../shared/utils/fleet'

const route = useRoute()
const toast = useToast()
const slug = computed(() => String(route.params.tenant_slug))
const id = computed(() => String(route.params.id))
const isNew = computed(() => id.value === 'new')
const like = computed(() => String(route.query.like ?? ''))
interface One extends Omit<FleetData, 'cars' | 'choices'> { car?: FleetCarData, cars?: FleetCarData[], history?: { id: string, at: string, by: string, reason: string, changes: string[] }[] }
const { data, error, refresh } = await useFetch<One>(() => isNew.value ? '/api/org/vehicles' : `/api/org/vehicles/${id.value}`, { query: computed(() => ({ slug: slug.value })) })
const car = computed(() => data.value?.car ?? null)
const editable = computed(() => !!data.value?.canEdit)
/** Papers too, while 82Brands reads an application (#1120); photos once we've said yes */
const papered = computed(() => !!data.value?.canPaper)
const photographed = computed(() => editable.value && !data.value?.applying)

// The plate stays out of the tab and the history
useHead({ title: () => isNew.value ? 'Add a car' : 'Your car' })

// ---- What it is
const thisYear = computed(() => Number(data.value?.today.slice(0, 4)))
const form = reactive({ type: '', seats: 4, make: '', model: '', year: '', colour: '', plate: '', airCon: true, bigBags: 2, childSeats: 0 })
const price = ref<PriceDraft>(draftOf(null, ''))
function fill() {
  const from = car.value ?? data.value?.cars?.find(c => c.id === like.value)
  if (from) Object.assign(form, { type: from.type, seats: from.seats, make: from.make, model: from.model, year: String(from.year), colour: from.colour, plate: car.value ? from.plate : '', airCon: from.airCon, bigBags: from.bigBags, childSeats: from.childSeats })
  else Object.assign(form, { type: data.value?.types[0]?.key ?? '', seats: 4, make: '', model: '', year: '', colour: '', plate: '', airCon: true, bigBags: 2, childSeats: 0 })
  // What was asked for, while it waits: saving the form again never takes it back by accident
  price.value = draftOf(from?.asked?.price ?? from?.price ?? null, data.value?.area ?? '')
  if (car.value?.asked) Object.assign(form, { type: car.value.asked.type, seats: car.value.asked.seats })
  filled = typedNow()
}
/** As it was last filled in: a photo or a paper added below reads the car again, and must not take what is being typed with it */
let filled = ''
const typedNow = () => JSON.stringify([form, price.value])
fill()
watch(data, () => { if (filled === typedNow()) fill() })
watch(like, fill)
const input = (withPrice: boolean): VehicleInput => ({ ...form, year: Number(form.year) || 0, seats: Number(form.seats), bigBags: Number(form.bigBags), childSeats: Number(form.childSeats), price: withPrice ? priceOf(price.value) : car.value?.price ?? null })

const step = ref<'what' | 'price'>('what')
const problems = ref<VehicleProblem[]>([])
const problem = (f: keyof VehicleInput) => problems.value.find(p => p.field === f)?.message
const found = (withPrice: boolean) => vehicleProblems(input(withPrice), { types: data.value!.types, areas: data.value!.areas, limits: data.value!.limits, thisYear: thisYear.value })
const top = () => nextTick(() => document.querySelector('#car-form')?.scrollIntoView({ block: 'start' }))
function toPrice() {
  problems.value = found(false).filter(p => p.field !== 'price')
  if (problems.value.length) return
  step.value = 'price'
  top()
}

const busy = ref('')
const failed = ref('')
/** The server's words, and beside each box what it says about it */
function say(e: unknown) {
  const about = (e as { data?: { data?: { problems?: VehicleProblem[] } } }).data?.data?.problems
  problems.value = about ?? []
  if (about?.some(p => p.field !== 'price')) step.value = 'what'
  failed.value = about?.length ? '' : fetchProblem(e).message
}
async function add(another: boolean) {
  problems.value = found(true)
  if (problems.value.length) return
  busy.value = another ? 'another' : 'add'
  failed.value = ''
  try {
    const made = await $fetch<{ id: string }>('/api/org/vehicles', { method: 'POST', query: { slug: slug.value }, body: input(true) })
    toast.add({ title: `${form.plate.toUpperCase()} is on your list`, color: 'success' })
    if (another) {
      await refresh()
      await navigateTo({ path: `/admin/${slug.value}/cars/new`, query: { like: made.id } })
      fill()
      step.value = 'what'
      top()
    }
    else await navigateTo(`/admin/${slug.value}/cars/${made.id}`)
  }
  catch (e) { say(e) }
  finally { busy.value = '' }
}

// ---- Changing it
const reason = ref('')
/** A host's own car that guests are sold: a new type, seats or price asks why, and for two-step sign-in */
const sold = computed(() => car.value?.cleared ? needsYes(car.value, { type: form.type, seats: Number(form.seats), price: priceOf(price.value) }) : [])
/** A partner's papers were read against the plate: a new one sends them back to be read */
const newPlate = computed(() => !!car.value && !data.value?.ownYes && plateKey(form.plate) !== plateKey(car.value.plate) && car.value.papers.some(p => p.state === 'checked'))
async function save() {
  problems.value = found(true)
  if (problems.value.length) return
  await change('save', { car: input(true), ...(reason.value.trim() ? { reason: reason.value.trim() } : {}) }, 'Saved')
}
async function change(what: string, body: Record<string, unknown>, done: string) {
  const mine = what === 'save'
  busy.value = what
  failed.value = ''
  try {
    const { waits } = await $fetch<{ waits: boolean }>(`/api/org/vehicles/${id.value}`, { method: 'PATCH', query: { slug: slug.value }, body: { ...body, seenAt: car.value!.seenAt } })
    toast.add({ title: waits ? 'Sent to 82Brands for a yes' : done, description: waits ? 'The car stays as it was until then.' : undefined, color: 'success' })
    if (mine) {
      reason.value = ''
      filled = typedNow()
    }
    await refresh()
  }
  catch (e) { say(e) }
  finally { busy.value = '' }
}
const taking = ref(false)
async function retire() {
  busy.value = 'retire'
  try {
    await $fetch(`/api/org/vehicles/${id.value}`, { method: 'DELETE', query: { slug: slug.value } })
    toast.add({ title: 'Off your list', color: 'success' })
    await navigateTo(`/admin/${slug.value}/cars`)
  }
  catch (e) { say(e) }
  finally { busy.value = '' }
}

// ---- Its papers
/** The newest of each kind: what was sent last says most about where it stands */
const papers = computed(() => CAR_PAPER_KEYS.filter(k => data.value?.needed.includes(k) || car.value?.papers.some(p => p.kind === k)).map((kind) => {
  const mine = car.value?.papers.filter(p => p.kind === kind) ?? []
  return { kind, label: CAR_PAPERS[kind].label, good: mine.filter(p => p.state === 'checked').sort((a, b) => b.expiresOn.localeCompare(a.expiresOn))[0], waiting: mine.find(p => p.state === 'waiting'), refused: mine.filter(p => p.state === 'refused').sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0] }
}))
const paperFailed = ref('')
const paper = reactive({ kind: '' as CarPaperKind | '', file: null as File | null, expiresOn: '' })
/** The phone's own picker, as for photos: the page carries no file field */
function pick(accept: string, got: (f: File) => void) {
  const el = document.createElement('input')
  el.type = 'file'
  el.accept = accept
  el.hidden = true
  el.addEventListener('change', () => {
    const f = el.files?.[0]
    el.remove()
    if (f) got(f)
  })
  el.addEventListener('cancel', () => el.remove())
  document.body.append(el)
  el.click()
}
const choosePaper = (kind: CarPaperKind) => pick('application/pdf,image/jpeg,image/png,image/webp', f => {
  paperFailed.value = ''
  Object.assign(paper, { kind, file: f, expiresOn: '' })
})
async function sendPaper() {
  if (!paper.file || !paper.expiresOn) return
  busy.value = 'paper'
  paperFailed.value = ''
  try {
    const body = new FormData()
    body.append('file', paper.file)
    const { file } = await $fetch<{ file: { id: string } }>('/api/org/files', { method: 'POST', query: { slug: slug.value }, body })
    await $fetch(`/api/org/vehicles/${id.value}/papers`, { method: 'POST', query: { slug: slug.value }, body: { kind: paper.kind, expiresOn: paper.expiresOn, fileId: file.id } })
    Object.assign(paper, { kind: '', file: null, expiresOn: '' })
    toast.add({ title: data.value?.ownYes ? 'Saved' : 'Sent to 82Brands to check', color: 'success' })
    await refresh()
  }
  catch (e) { paperFailed.value = fetchProblem(e).message }
  finally { busy.value = '' }
}

// ---- Its photos
const photoFailed = ref('')
const addPhoto = () => pick(LISTING_PHOTO_ACCEPT, async (f) => {
  photoFailed.value = f.size > LISTING_PHOTO_MAX_BYTES ? LISTING_PHOTO_WORDS.size : ''
  if (photoFailed.value) return
  busy.value = 'photo'
  try {
    const body = new FormData()
    body.append('file', f)
    await $fetch(`/api/org/vehicles/${id.value}/photos`, { method: 'POST', query: { slug: slug.value }, body })
    await refresh()
  }
  catch (e) { photoFailed.value = fetchProblem(e).message }
  finally { busy.value = '' }
})
async function dropPhoto(photo: string) {
  busy.value = photo
  photoFailed.value = ''
  try {
    await $fetch(`/api/org/vehicles/${id.value}/photos/${photo}`, { method: 'DELETE', query: { slug: slug.value } })
    await refresh()
  }
  catch (e) { photoFailed.value = fetchProblem(e).message }
  finally { busy.value = '' }
}
const now = computed(() => car.value && data.value ? fleetCarNow(car.value, data.value) : null)
const typeItems = computed(() => data.value?.types.map(t => ({ value: t.key, label: t.name })) ?? [])
</script>

<template>
  <UDashboardPanel id="car">
    <template #header>
      <UDashboardNavbar :title="isNew ? 'Add a car' : car?.plate ?? 'Car'">
        <template #leading>
          <UButton :to="`/admin/${slug}/cars`" icon="i-lucide-chevron-left" color="neutral" variant="ghost" aria-label="Back to your cars" />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" :color="error.statusCode === 404 ? 'neutral' : 'error'" variant="subtle" :title="error.statusCode === 404 ? 'That car isn\'t on your list' : 'Could not load this car'" :description="error.statusCode === 404 ? 'It may have been taken off.' : 'Reload the page to try again.'" />
      <div v-else-if="data" class="flex w-full max-w-xl flex-col gap-8 pb-10">
        <FleetApplying v-if="data.applying" :slug="slug" :status="data.applying" :can-edit="data.canEdit" :can-paper="data.canPaper" />
        <template v-if="car && now">
          <section class="flex flex-col items-start gap-2">
            <h1 class="text-lg font-semibold text-highlighted">
              {{ fleetCarName(car) }}
            </h1>
            <UBadge :color="now.color" variant="subtle" size="lg" :label="now.words" />
            <UAlert v-if="car.asked" color="warning" variant="subtle" title="Waiting for 82Brands" :description="`The car stays as it was until then. ${needsYes(car, car.asked).map(f => clearedWords(f, car![f], car!.asked![f], data!.types)).join('. ')}.`" />
            <UAlert v-if="car.askedNote" color="error" variant="subtle" title="82Brands couldn't take your last change" :description="car.askedNote" />
          </section>

          <section class="flex flex-col gap-3" aria-labelledby="papers">
            <h2 id="papers" class="font-semibold text-highlighted">
              Papers
            </h2>
            <div v-for="p in papers" :key="p.kind" class="flex flex-col gap-3 rounded-xl border border-default bg-default p-4">
              <div>
                <h3 class="font-semibold text-highlighted">
                  {{ p.label }}
                </h3>
                <p v-if="p.good" class="text-sm font-semibold" :class="p.good.expiresOn < data.today ? 'text-error' : 'text-success'">
                  {{ p.good.expiresOn < data.today ? 'Ran out' : 'Good until' }} {{ fleetDay(p.good.expiresOn) }}
                </p>
                <p v-if="p.waiting" class="text-sm text-warning">
                  {{ p.good ? 'The new one is' : 'It is' }} with 82Brands to check
                </p>
                <p v-else-if="p.refused && (!p.good || p.refused.sentAt.slice(0, 10) >= (p.good.checkedOn ?? ''))" class="text-sm text-error">
                  82Brands sent it back: {{ p.refused.note }}
                </p>
                <p v-else-if="!p.good" class="text-sm text-muted">
                  Not in yet. This car can't go without it.
                </p>
              </div>
              <template v-if="papered">
                <form v-if="paper.kind === p.kind" class="flex flex-col gap-3" novalidate @submit.prevent="sendPaper">
                  <p class="text-sm break-all">
                    {{ paper.file?.name }}
                  </p>
                  <UFormField label="The last day it is good for">
                    <UInput v-model="paper.expiresOn" type="date" :min="data.today" size="lg" class="w-full" required />
                  </UFormField>
                  <p v-if="paperFailed" class="text-sm text-error" role="alert">
                    {{ paperFailed }}
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <UButton type="submit" :label="data.ownYes ? 'Save' : 'Send it'" :loading="busy === 'paper'" size="lg" />
                    <UButton label="Choose another" color="neutral" variant="outline" size="lg" @click="choosePaper(p.kind)" />
                  </div>
                </form>
                <UButton v-else icon="i-lucide-camera" :label="`Add the ${p.good || p.waiting ? 'new ' : ''}${CAR_PAPERS[p.kind].words}`" color="neutral" variant="outline" size="lg" block @click="choosePaper(p.kind)" />
              </template>
            </div>
          </section>

          <section v-if="!data.applying || car.photos.length" class="flex flex-col gap-3" aria-labelledby="this-car">
            <h2 id="this-car" class="font-semibold text-highlighted">
              This car
            </h2>
            <div v-if="!data.applying" class="rounded-xl border border-default bg-default p-4">
              <USwitch :model-value="!car.offRoad" :disabled="!editable || !!busy" label="On the road" description="Turn it off while it's being repaired. Trips already booked aren't changed." @update:model-value="on => change('road', { offRoad: !on }, on ? 'On the road' : 'Off the road')" />
            </div>
            <div v-if="photographed || car.photos.length" class="flex flex-col gap-3 rounded-xl border border-default bg-default p-4">
              <h3 class="font-semibold text-highlighted">
                Photos
              </h3>
              <ul v-if="car.photos.length" class="grid grid-cols-3 gap-2">
                <li v-for="(p, i) in car.photos" :key="p" class="relative">
                  <img :src="`/api/org/vehicles/${car.id}/photos/${p}?slug=${slug}`" :alt="`${fleetCarName(car)}, photo ${i + 1}`" class="aspect-4/3 w-full rounded-lg object-cover">
                  <UButton v-if="photographed" icon="i-lucide-x" color="neutral" size="sm" class="absolute top-1 right-1" :aria-label="`Take photo ${i + 1} off`" :loading="busy === p" @click="dropPhoto(p)" />
                </li>
              </ul>
              <p v-if="photoFailed" class="text-sm text-error" role="alert">
                {{ photoFailed }}
              </p>
              <UButton v-if="photographed && car.photos.length < data.limits.mostPhotos" icon="i-lucide-image-plus" label="Add a photo" color="neutral" variant="outline" size="lg" block :loading="busy === 'photo'" @click="addPhoto" />
            </div>
          </section>
        </template>

        <form id="car-form" class="flex scroll-mt-4 flex-col gap-5" novalidate @submit.prevent="isNew ? step === 'what' ? toPrice() : add(false) : save()">
          <h2 v-if="car" class="font-semibold text-highlighted">
            Its details and price
          </h2>
          <fieldset v-show="!isNew || step === 'what'" :disabled="!editable" class="flex min-w-0 flex-col gap-5">
            <UFormField name="type" :error="problem('type')">
              <URadioGroup v-model="form.type" legend="What is it?" :items="typeItems" :disabled="!editable" variant="card" size="lg" indicator="hidden" :ui="{ fieldset: 'grid grid-cols-2 gap-2', item: 'p-3' }">
                <template #label="{ item }">
                  <span class="flex flex-col gap-2"><FleetCarIcon :kind="typeOf(data.types, String((item as { value: string }).value)).kind" />{{ (item as { label: string }).label }}</span>
                </template>
              </URadioGroup>
            </UFormField>
            <UFormField label="Seats for guests" help="Don't count the driver's." name="seats" :error="problem('seats')">
              <UInputNumber v-model="form.seats" :min="1" :max="data.limits.mostSeats" size="lg" class="w-40" />
            </UFormField>
            <div class="grid grid-cols-2 gap-x-3 gap-y-5">
              <UFormField label="Make" name="make" :error="problem('make')">
                <UInput v-model="form.make" placeholder="Toyota" :maxlength="VEHICLE_TEXT.make" autocomplete="off" size="lg" class="w-full" />
              </UFormField>
              <UFormField label="Model" name="model" :error="problem('model')">
                <UInput v-model="form.model" placeholder="Hiace" :maxlength="VEHICLE_TEXT.model" autocomplete="off" size="lg" class="w-full" />
              </UFormField>
              <UFormField label="Year" name="year" :error="problem('year')">
                <UInput v-model="form.year" inputmode="numeric" :maxlength="4" placeholder="2019" autocomplete="off" size="lg" class="w-full" />
              </UFormField>
              <UFormField label="Colour" name="colour" :error="problem('colour')">
                <UInput v-model="form.colour" placeholder="White" :maxlength="VEHICLE_TEXT.colour" autocomplete="off" size="lg" class="w-full" />
              </UFormField>
            </div>
            <UFormField label="Number plate" help="A guest sees it only on the day." name="plate" :error="problem('plate')">
              <UInput v-model="form.plate" placeholder="GT 5512-20" :maxlength="20" autocomplete="off" autocapitalize="characters" size="lg" class="w-full" />
            </UFormField>
            <USwitch v-model="form.airCon" :disabled="!editable" label="Air conditioning" />
            <div class="grid grid-cols-2 gap-3">
              <UFormField label="Big bags it takes" name="bigBags" :error="problem('bigBags')">
                <UInputNumber v-model="form.bigBags" :min="0" :max="BIG_BAGS_MOST" size="lg" class="w-full" />
              </UFormField>
              <UFormField label="Children's seats" name="childSeats" :error="problem('childSeats')">
                <UInputNumber v-model="form.childSeats" :min="0" :max="20" size="lg" class="w-full" />
              </UFormField>
            </div>
          </fieldset>
          <FleetPriceForm v-if="!isNew || step === 'price'" v-model="price" :areas="data.areas" :day-fuel="data.limits.dayFuel" :problem="problem('price')" :disabled="!editable" />

          <template v-if="editable">
            <p v-if="failed" class="text-sm text-error" role="alert">
              {{ failed }}
            </p>
            <p v-if="problems.some(p => p.field !== 'price')" class="text-sm text-error" role="alert">
              {{ problems.length === 1 ? '1 answer needs' : `${problems.length} answers need` }} another look above.
            </p>
            <template v-if="isNew">
              <UButton v-if="step === 'what'" type="submit" label="Next: its price" size="lg" block />
              <div v-else class="flex flex-col gap-2">
                <UButton type="submit" label="Save this car" size="lg" block :loading="busy === 'add'" />
                <UButton label="Save, and add a car like it" color="neutral" variant="outline" size="lg" block :loading="busy === 'another'" @click="add(true)" />
                <UButton label="Back" color="neutral" variant="ghost" size="lg" block @click="step = 'what'" />
              </div>
            </template>
            <template v-else>
              <UFormField v-if="sold.length && data.ownYes" label="Why does it change?" help="Guests are sold this car as it is now, so a new type, seats or price asks for two-step sign-in and a reason." required>
                <UInput v-model="reason" :maxlength="300" autocomplete="off" size="lg" class="w-full" />
              </UFormField>
              <p v-else-if="sold.length" class="text-sm text-warning">
                82Brands says yes to a new type, seats or price first. The old one stands until then.
              </p>
              <p v-if="newPlate" class="text-sm text-warning">
                With a new number plate, 82Brands reads this car's papers again. It can't go until then, so add its new ones if they changed.
              </p>
              <UButton type="submit" :label="sold.length && !data.ownYes ? 'Save, and ask 82Brands' : 'Save'" size="lg" block :loading="busy === 'save'" />
            </template>
          </template>
        </form>

        <section v-if="data.history?.length" class="flex flex-col gap-2" aria-labelledby="history">
          <h2 id="history" class="font-semibold text-highlighted">
            How it has changed
          </h2>
          <ul class="flex flex-col gap-2 text-sm">
            <li v-for="h in data.history" :key="h.id">
              <b>{{ fleetDay(h.at.slice(0, 10)) }}, {{ h.by }}</b>: {{ h.changes.join('. ') || 'First yes' }}<span v-if="h.changes.length" class="text-muted">. {{ h.reason }}</span>
            </li>
          </ul>
        </section>

        <section v-if="car && editable" class="flex flex-col items-start gap-3 border-t border-default pt-6">
          <template v-if="taking">
            <p>
              Take {{ car.plate }} off your list? {{ data.applying ? '' : 'Its past trips are kept. To stop it for a while, turn off On the road instead.' }}
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton label="Take it off my list" color="error" size="lg" :loading="busy === 'retire'" @click="retire" />
              <UButton label="Keep it" color="neutral" variant="outline" size="lg" @click="taking = false" />
            </div>
          </template>
          <UButton v-else label="I no longer have this car" color="neutral" variant="ghost" @click="taking = true" />
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>
