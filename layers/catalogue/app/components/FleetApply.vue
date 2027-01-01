<script setup lang="ts">
/**
 * Applying to hire your cars out (#1120, D530), made for a phone: about you,
 * your cars, what's left, then where it stands. Each answer is saved as it is
 * given, so they can stop and finish on another phone by signing in. 82Brands
 * decides; nothing is sold before it does (D291).
 */
import { APPLICATION_LIMITS as MAX, REACH_WORDS, type ApplicationFields, type ApplicationStatus, type Reach } from '../../../shared/shared/utils/orgApplication'
import type { CountryAreas } from '../../shared/utils/fleet'

export interface CarApplication extends ApplicationFields { status: ApplicationStatus, submittedAt: string | null, decisionNote: string | null, canEdit: boolean, ridesOpen: boolean, areas: CountryAreas | null, cars: { count: number, unpriced: number, papersIn: number, papersNeeded: number, most: number } | null, problems: { field: string, message: string }[] }
/** What they had typed in the other kinds' form before they chose this one */
type Shared = Pick<ApplicationFields, 'contactName' | 'contactPhone' | 'area' | 'businessType' | 'registrationNumber'>
const props = defineProps<{ slug: string, application: CarApplication, typed: Shared }>()
const emit = defineEmits<{ saved: [CarApplication], typed: [Shared] }>()
const a = computed(() => props.application)
const editable = computed(() => a.value.canEdit && a.value.ridesOpen && canEditApplication(a.value.status))

const STEPS = ['about', 'cars', 'left'] as const
type Step = typeof STEPS[number]
const route = useRoute()
const step = defineModel<Step | 'sent'>('step', { default: 'about' })
if (!canEditApplication(a.value.status)) step.value = 'sent'
else if (STEPS.includes(route.query.step as Step)) step.value = route.query.step as Step
function go(to: Step) {
  step.value = to
  nextTick(() => document.querySelector('#fleet-apply')?.scrollIntoView({ block: 'start' }))
}

// ---- About you, saved as they go
type About = Shared & Pick<ApplicationFields, 'homeArea' | 'reach'>
const KEYS = ['contactName', 'contactPhone', 'area', 'homeArea', 'reach', 'businessType', 'registrationNumber'] as const
const from = { ...a.value, ...props.typed }
const form = reactive({ contactName: from.contactName ?? '', contactPhone: from.contactPhone ?? '', area: from.area ?? '', homeArea: from.homeArea ?? undefined as string | undefined, reach: from.reach ?? undefined as Reach | undefined, businessType: from.businessType ?? undefined as 'person' | 'registered' | undefined, registrationNumber: from.registrationNumber ?? '' })
const areaItems = computed(() => [...(a.value.areas?.cities ?? []), ...(a.value.areas?.regions ?? []).filter(r => !a.value.areas?.cities.includes(r))])
const state = ref<'saved' | 'saving' | 'failed'>('saved')
const failed = ref('')
const now = (): About => ({ contactName: form.contactName.trim() || null, contactPhone: form.contactPhone.trim() || null, area: form.area.trim() || null, homeArea: form.homeArea ?? null, reach: form.reach ?? null, businessType: form.businessType ?? null, registrationNumber: form.businessType === 'registered' ? form.registrationNumber.trim() || null : null })
const onServer = (x: ApplicationFields): About => ({ contactName: x.contactName, contactPhone: x.contactPhone, area: x.area, homeArea: x.homeArea, reach: x.reach, businessType: x.businessType, registrationNumber: x.registrationNumber })
/** As the server last had it. Only what differs is sent, so a page left open on another phone never puts an older answer back (#868) */
let kept = onServer(a.value)
/** "Cars for hire" is the first thing they say, so it is kept before anything else is */
let chosen = a.value.kind === 'rides'
const unsaved = (): Partial<About> => { const n = now(); return Object.fromEntries(KEYS.filter(k => n[k] !== kept[k]).map(k => [k, n[k]])) }
const behind = () => editable.value && (!chosen || Object.keys(unsaved()).length > 0)
let due: ReturnType<typeof setTimeout> | undefined
let running: Promise<boolean> | null = null
/** One at a time, until nothing is left to send: whoever asks meanwhile waits for the same answer */
function save(): Promise<boolean> {
  clearTimeout(due)
  running ??= (async () => {
    try {
      // Never more than it could be typing for: an answer that comes back another way isn't sent for ever
      for (let i = 0; i < 50 && behind(); i++) {
        state.value = 'saving'
        const part = unsaved()
        const before = now()
        const x = await $fetch<CarApplication>('/api/org/application', { method: 'PUT', body: { slug: props.slug, kind: 'rides', ...part } })
        chosen = true
        kept = onServer(x)
        // Answered elsewhere meanwhile, and not being typed here: it shows here too
        const typing = now()
        for (const k of KEYS) if (!(k in part) && typing[k] === before[k] && kept[k] !== typing[k]) Object.assign(form, { [k]: kept[k] ?? (['homeArea', 'reach', 'businessType'].includes(k) ? undefined : '') })
        emit('saved', { ...a.value, ...x })
      }
      state.value = 'saved'
      failed.value = ''
      return true
    }
    catch (e) {
      state.value = 'failed'
      const said = asApiError(e)?.data?.statusMessage
      failed.value = said ?? 'We couldn\'t save that. Check your signal: we keep trying.'
      // Only what may pass by itself is tried again
      if (!said) due = setTimeout(save, 8000)
      return false
    }
    finally { running = null }
  })()
  return running
}
watch(form, () => {
  emit('typed', now())
  if (!behind()) return
  if (state.value === 'saved') state.value = 'saving'
  clearTimeout(due)
  due = setTimeout(save, 700)
})
onMounted(() => { if (behind()) void save() })
useEventListener('online', () => { if (behind()) void save() })
useEventListener('beforeunload', (e) => { if (behind()) e.preventDefault() })
onBeforeRouteLeave(async () => !behind() || await save() || confirm('Your last answer isn\'t saved. Leave without it?'))
onBeforeUnmount(() => { clearTimeout(due); if (behind()) void save() })

const tried = ref(false)
const ABOUT = ['contactName', 'contactPhone', 'area', 'homeArea', 'reach', 'businessType', 'registrationNumber']
const missing = computed(() => applicationProblems({ ...now(), kind: 'rides', about: null, licence: null, licenceFileId: null }, a.value.cars ?? undefined))
const aboutLeft = computed(() => missing.value.filter(p => ABOUT.includes(p.field)))
const problem = (k: string) => tried.value ? missing.value.find(p => p.field === k)?.message : undefined
async function toCars() {
  tried.value = true
  if (aboutLeft.value.length) {
    await nextTick()
    document.querySelector<HTMLElement>('#fleet-apply [aria-invalid="true"]')?.focus()
    return
  }
  if (await save()) go('cars')
}

// ---- Your cars
const slugRef = computed(() => props.slug)
const { data: fleet, refresh: refreshFleet } = await useFleetList(slugRef, a.value.kind === 'rides')
const { source, reading, failed: fileFailed, upload, ourSheet } = useFleetFile(fleet, slugRef, useToast())
/** What the list and the application are now. With no signal both stay as they were last */
async function again() {
  const [, x] = await Promise.all([refreshFleet().catch(() => {}), $fetch<CarApplication>('/api/org/application', { query: { slug: props.slug } }).catch(() => null)])
  if (x) emit('saved', x)
}
watch(step, (s) => { if (s === 'cars' || s === 'left') void again() })
const cars = computed(() => fleet.value?.cars ?? [])
const driverWords = (c: FleetCarData) => !c.price ? 'needs its price' : c.price.mode !== 'day' || c.price.driver === 'always' ? 'with a driver' : c.price.driver === 'never' ? 'no driver' : 'driver if they want one'

// ---- What's left
const carsLeft = computed(() => missing.value.find(p => p.field === 'cars'))
const count = (n: number) => `${n} ${n === 1 ? 'car' : 'cars'}`
const paperNames = computed(() => (fleet.value?.needed ?? []).map(k => CAR_PAPERS[k].label).join(', ') || 'None needed just now')
const papersLeft = computed(() => (a.value.cars?.papersNeeded ?? 0) - (a.value.cars?.papersIn ?? 0))
const toDo = computed(() => (aboutLeft.value.length ? 1 : 0) + (carsLeft.value ? 1 : 0))
const declare = ref(false)
const busy = ref(false)
async function send() {
  tried.value = true
  if (toDo.value || !declare.value) return
  busy.value = true
  failed.value = ''
  try {
    if (!await save()) return
    emit('saved', { ...a.value, ...await $fetch<CarApplication>('/api/org/application/submit', { method: 'POST', body: { slug: props.slug, declare: true } }) })
    step.value = 'sent'
    window.scrollTo({ top: 0 })
  }
  catch (e) { failed.value = asApiError(e)?.data?.statusMessage ?? 'We couldn\'t send it. Try again.' }
  finally { busy.value = false }
}
const sentAt = computed(() => a.value.submittedAt ? new Date(a.value.submittedAt).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : '')
const YES_NO = [{ value: 'registered', label: 'Yes' }, { value: 'person', label: 'No, just me' }]
const REACHES = (Object.keys(REACH_WORDS) as Reach[]).map(value => ({ value, label: REACH_WORDS[value] }))
const PICK = { fieldset: 'w-full', item: 'flex-1' }
</script>

<template>
  <section id="fleet-apply" class="flex scroll-mt-4 flex-col gap-6">
    <UAlert v-if="!a.ridesOpen && canEditApplication(a.status)" color="neutral" variant="subtle" title="We aren't taking on car owners just now" description="What you've filled in is kept. Come back later, or message us." />
    <p v-else-if="step !== 'sent' && editable" class="flex items-center gap-2 text-sm font-medium" :class="state === 'failed' ? 'text-error' : 'text-success'" role="status">
      <UIcon :name="state === 'saved' ? 'i-lucide-check' : state === 'failed' ? 'i-lucide-triangle-alert' : 'i-lucide-loader-circle'" class="size-4 shrink-0" />
      {{ state === 'saved' ? 'Saved. Finish on any phone or computer: just sign in.' : state === 'failed' ? failed : 'Saving' }}
    </p>

    <form v-if="step === 'about'" class="flex flex-col gap-5" novalidate @submit.prevent="toCars">
      <fieldset :disabled="!editable" class="flex min-w-0 flex-col gap-5">
        <UFormField label="Your name" name="contact-name" :error="problem('contactName')">
          <UInput v-model="form.contactName" :maxlength="MAX.contactName" autocomplete="name" size="lg" class="w-full" />
        </UFormField>
        <UFormField label="A number we can ring" help="Guests never see this." name="contact-phone" :error="problem('contactPhone')">
          <UInput v-model="form.contactPhone" type="tel" :maxlength="MAX.contactPhone" autocomplete="tel" size="lg" class="w-full" />
        </UFormField>
        <UFormField label="Where do you keep your cars?" name="area" :error="problem('area')">
          <UInput v-model="form.area" :maxlength="MAX.area" placeholder="Tema, Community 9" size="lg" class="w-full" />
        </UFormField>
        <UFormField label="Your area" help="Your prices can differ outside it." name="home-area" :error="problem('homeArea')">
          <USelect v-model="form.homeArea" :items="areaItems" :disabled="!editable" placeholder="Choose one" size="lg" class="w-full" />
        </UFormField>
        <UFormField name="reach" :error="problem('reach')">
          <URadioGroup v-model="form.reach" legend="How far do you go?" :items="REACHES" :disabled="!editable" orientation="horizontal" variant="table" size="lg" :ui="PICK" />
        </UFormField>
        <UFormField name="business-type" :error="problem('businessType')">
          <URadioGroup v-model="form.businessType" legend="Is the business registered?" :items="YES_NO" :disabled="!editable" orientation="horizontal" variant="table" size="lg" :ui="PICK" />
        </UFormField>
        <UFormField v-if="form.businessType === 'registered'" label="Its registration number" name="registration-number" :error="problem('registrationNumber')">
          <UInput v-model="form.registrationNumber" :maxlength="MAX.registrationNumber" autocomplete="off" size="lg" class="w-full" />
        </UFormField>
      </fieldset>
      <UButton v-if="editable" type="submit" label="Now your cars" size="lg" block :loading="state === 'saving' && tried && !aboutLeft.length" />
    </form>

    <template v-else-if="step === 'cars'">
      <p v-if="fileFailed" class="text-sm font-semibold text-error" role="alert">
        {{ fileFailed }}
      </p>
      <LazyFleetUpload v-if="source && fleet" :key="source.n" :data="fleet" :slug="slug" :source="source" :refresh="again" @done="source = null" @another="upload" />
      <template v-else>
        <div>
          <h2 class="text-lg font-semibold text-highlighted">
            Your cars
          </h2>
          <p class="text-sm text-muted">
            {{ cars.length ? `${count(cars.length)} so far` : 'Add one, or bring a list you already have.' }}
          </p>
        </div>
        <ul v-if="cars.length" class="overflow-hidden rounded-xl border border-default bg-default">
          <li v-for="c in cars" :key="c.id" class="border-t border-default first:border-t-0">
            <NuxtLink :to="`/admin/${slug}/cars/${c.id}`" class="flex min-h-16 items-center gap-4 p-4">
              <span class="flex w-16 shrink-0 justify-center"><FleetCarIcon :kind="typeOf(fleet!.types, c.type).kind" /></span>
              <span class="min-w-0 flex-1"><b class="block text-highlighted">{{ c.plate }}</b><span class="block text-sm" :class="c.price ? 'text-muted' : 'font-semibold text-error'">{{ c.seats }} seats, {{ driverWords(c) }}</span></span>
              <UIcon name="i-lucide-chevron-right" class="size-5 shrink-0 text-muted" />
            </NuxtLink>
          </li>
        </ul>
        <template v-if="editable">
          <UButton :to="`/admin/${slug}/cars/new`" icon="i-lucide-plus" label="Add a car" color="neutral" variant="outline" size="lg" block />
          <div class="flex flex-col gap-3 rounded-xl bg-elevated p-4">
            <h3 class="font-semibold text-highlighted">
              More than a few?
            </h3>
            <p class="text-sm">
              Put them in Excel or Google Sheets and upload the list, here or on a computer. Your own column names are fine.{{ a.cars ? ` Up to ${count(a.cars.most)} for now.` : '' }}
            </p>
            <div class="grid grid-cols-2 gap-2">
              <UButton icon="i-lucide-upload" label="Upload a list" color="neutral" variant="outline" size="lg" block :loading="reading" :disabled="!fleet" @click="upload" />
              <UButton icon="i-lucide-download" label="Our sheet" color="neutral" variant="outline" size="lg" block :disabled="!fleet" @click="ourSheet" />
            </div>
          </div>
          <div class="flex flex-col gap-2">
            <UButton label="See what's left" size="lg" block @click="go('left')" />
            <UButton label="Back" color="neutral" variant="ghost" size="lg" block @click="go('about')" />
          </div>
        </template>
      </template>
    </template>

    <template v-else-if="step === 'left'">
      <h2 class="text-2xl font-semibold text-highlighted">
        {{ toDo ? `${toDo} ${toDo === 1 ? 'thing' : 'things'} before you send it` : 'Ready to send' }}
      </h2>
      <ul class="overflow-hidden rounded-xl border border-default bg-default">
        <li v-for="x in [{ key: 'about', h: 'About you', words: aboutLeft.length ? aboutLeft[0]!.message : [form.contactName, form.area].filter(Boolean).join(', '), ok: !aboutLeft.length }, { key: 'cars', h: 'Your cars', words: carsLeft?.message ?? count(a.cars?.count ?? 0), ok: !carsLeft }]" :key="x.key" class="flex items-center gap-3 border-t border-default p-4 first:border-t-0">
          <UIcon :name="x.ok ? 'i-lucide-circle-check-big' : 'i-lucide-circle'" class="size-6 shrink-0" :class="x.ok ? 'text-success' : 'text-muted'" />
          <span class="min-w-0 flex-1"><b class="block text-highlighted">{{ x.h }}</b><span class="block text-sm" :class="x.ok ? 'text-muted' : 'text-error'">{{ x.words }}</span></span>
          <UButton :label="x.ok ? 'Change' : 'Fix it'" :aria-label="`${x.ok ? 'Change' : 'Fix it'}: ${x.h}`" color="neutral" variant="link" @click="go(x.key as Step)" />
        </li>
      </ul>
      <div>
        <h3 class="font-semibold text-highlighted">
          Before you can be booked
        </h3>
        <p class="text-sm text-muted">
          None of this stops you sending it.
        </p>
      </div>
      <ul class="overflow-hidden rounded-xl border border-default bg-default">
        <li class="flex items-center gap-3 p-4">
          <UIcon :name="papersLeft || !a.cars?.count ? 'i-lucide-circle' : 'i-lucide-circle-check-big'" class="size-6 shrink-0" :class="papersLeft || !a.cars?.count ? 'text-muted' : 'text-success'" />
          <span class="min-w-0 flex-1"><b class="block text-highlighted">Papers for each car</b><span class="block text-sm text-muted">{{ paperNames }}{{ a.cars?.count ? `: ${a.cars.papersIn} of ${a.cars.papersNeeded} in` : '' }}</span></span>
          <UButton v-if="a.cars?.count && papersLeft" label="Add" aria-label="Add papers" color="neutral" variant="link" :to="`/admin/${slug}/cars`" />
        </li>
        <li class="flex items-center gap-3 border-t border-default p-4">
          <UIcon name="i-lucide-circle" class="size-6 shrink-0 text-muted" />
          <span><b class="block text-highlighted">Our agreement</b><span class="block text-sm text-muted">We ring you first, then you sign it</span></span>
        </li>
        <li class="flex items-center gap-3 border-t border-default p-4">
          <UIcon name="i-lucide-circle" class="size-6 shrink-0 text-muted" />
          <span><b class="block text-highlighted">Where we pay you</b><span class="block text-sm text-muted">Mobile money. You add it once we've said yes</span></span>
        </li>
      </ul>
      <form v-if="editable" class="flex flex-col gap-4" @submit.prevent="send">
        <UCheckbox v-model="declare" name="declare" label="What I've written is true, and I may act for this business" />
        <p v-if="tried && !declare" class="text-sm text-error" role="alert">
          Tick this before you send it.
        </p>
        <p v-if="failed && state !== 'failed'" class="text-sm text-error" role="alert">
          {{ failed }}
        </p>
        <UButton type="submit" label="Send to 82Brands" size="lg" block :loading="busy" :disabled="!!toDo" />
        <p class="text-sm text-muted">
          A person reads it and rings you. Guests see nothing until we've said yes and your papers are checked.
        </p>
      </form>
    </template>

    <template v-else-if="a.status === 'submitted'">
      <p>
        Someone will ring you on <b class="whitespace-nowrap">{{ a.contactPhone }}</b>.
      </p>
      <ol class="flex flex-col gap-4">
        <li v-for="x in [{ h: 'Sent', words: sentAt, icon: 'i-lucide-circle-check-big', on: 'text-success' }, { h: 'We ring you', words: 'We ask about your cars and your drivers', icon: 'i-lucide-clock', on: 'text-primary' }, { h: 'You sign our agreement', words: 'Then we say yes, and you add where we pay you', icon: 'i-lucide-circle', on: 'text-muted' }, { h: 'We check each car\'s papers', words: 'A car can go as soon as its own are checked', icon: 'i-lucide-circle', on: 'text-muted' }]" :key="x.h" class="flex gap-3">
          <UIcon :name="x.icon" class="size-6 shrink-0" :class="x.on" /><span><b class="block text-highlighted">{{ x.h }}</b><span class="block text-sm text-muted">{{ x.words }}</span></span>
        </li>
      </ol>
      <div v-if="papersLeft && a.canEdit && a.ridesOpen" class="flex flex-col gap-3 rounded-xl border border-default bg-default p-4">
        <h3 class="font-semibold text-highlighted">
          Save a few days
        </h3>
        <p class="text-sm">
          {{ papersLeft }} of your {{ a.cars?.papersNeeded }} papers {{ papersLeft === 1 ? 'is' : 'are' }} still to come. Take photos of them now.
        </p>
        <UButton :to="`/admin/${slug}/cars`" icon="i-lucide-camera" label="Add papers" size="lg" block />
      </div>
    </template>
  </section>
</template>
