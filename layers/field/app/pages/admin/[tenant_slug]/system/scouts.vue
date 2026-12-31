<script setup lang="ts">
/**
 * System → Scouts (#1102, D441, D442): the areas scouts work, who works
 * them, invitations, and every prospect found. Sys-admins only (the server's
 * System guard and each route check). docs/manual/43-scouts.md
 */
import { AREA_LIMITS, categoryName, parsePin, pinWords, PROSPECT_STATUSES, type ScoutCategory, VISIT_OUTCOMES } from '../../../../../shared/utils/scouts'
import { emptyPack, packItems, packDayWords, noticeWords, PACK_KINDS, PACK_MODES, PACK_OUTINGS, PHOTO_KINDS, rateWords } from '../../../../../shared/utils/packs'
import type { PackRules } from '../../../../../shared/utils/packRules'
import type { OfficeArea, OfficeProspect, OfficeScout } from '../../../../../server/utils/scoutOffice'

const toast = useToast()
const { data, refresh, error } = await useFetch<{ areas: OfficeArea[], scouts: OfficeScout[], invited: Array<{ id: string, email: string, until: string }>, prospects: OfficeProspect[], prospectsInAll: number, packRules: PackRules, categories: ScoutCategory[] }>('/api/admin/scouts', { key: 'admin-scouts' })
const areas = computed(() => data.value?.areas ?? [])
const scouts = computed(() => data.value?.scouts ?? [])
const day = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' })
const busy = ref('')
async function run(key: string, work: () => Promise<unknown>, done: string) {
  busy.value = key
  try {
    await work()
    toast.add({ title: done, color: 'success' })
    await refresh()
    return true
  }
  catch (e) {
    toast.add({ title: asApiError(e)?.data?.statusMessage ?? 'That didn\'t save. Try again.', color: 'error' })
    return false
  }
  finally {
    busy.value = ''
  }
}

/* ---- areas ---- */
const editing = ref<OfficeArea | 'new' | null>(null)
const form = reactive({ name: '', pin: '', km: 5 })
const formProblem = computed(() => form.name.trim().length < 2 ? 'Give it a name.' : !parsePin(form.pin) ? 'Paste the pin as two numbers, like 6.20361, 0.08912.' : '')
const tried = ref(false)
function edit(a: OfficeArea | 'new') {
  Object.assign(form, a === 'new' ? { name: '', pin: '', km: 5 } : { name: a.name, pin: pinWords(a), km: a.radiusMetres / 1000 })
  tried.value = false
  editing.value = a
}
async function saveArea() {
  tried.value = true
  const pin = parsePin(form.pin)
  const a = editing.value
  if (!a || !pin || formProblem.value) return
  // An untouched pin is sent as it is kept, not as the five decimals shown
  const kept = a !== 'new' && form.pin === pinWords(a) ? { lat: a.lat, lng: a.lng } : pin
  const body = { name: form.name, ...kept, radiusMetres: Math.round(form.km * 1000) }
  const ok = await run('area', () => a === 'new' ? $fetch('/api/admin/scouts/areas', { method: 'POST', body }) : $fetch(`/api/admin/scouts/areas/${a.id}`, { method: 'PATCH', body }), a === 'new' ? `${form.name.trim()} is open` : 'Area saved')
  if (ok) editing.value = null
}
const turn = (a: OfficeArea) => run(`turn-${a.id}`, () => $fetch(`/api/admin/scouts/areas/${a.id}`, { method: 'PATCH', body: { open: !a.open } }), a.open ? `${a.name} is closed. Nobody can add a prospect there` : `${a.name} is open again`)
const setScouts = (a: OfficeArea, ids: string[]) => run(`scouts-${a.id}`, () => $fetch(`/api/admin/scouts/areas/${a.id}/scouts`, { method: 'PUT', body: { scouts: ids } }), `${a.name}: ${ids.length} ${ids.length === 1 ? 'scout' : 'scouts'}`)

/* ---- people ---- */
const email = ref('')
async function invite() {
  const to = email.value.trim()
  if (await run('invite', () => $fetch('/api/admin/scouts/people', { method: 'POST', body: { email: to } }), `Invitation sent to ${to}`)) email.value = ''
}
const leaving = ref<OfficeScout | null>(null)
async function remove() {
  const s = leaving.value
  if (s && await run('remove', () => $fetch(`/api/admin/scouts/people/${s.id}`, { method: 'DELETE' }), `${s.name} is no longer a scout`)) leaving.value = null
}

/* ---- one of them, by name or number; shown in place of the list until cleared away ---- */
const looking = ref('')
const found = ref<OfficeProspect[] | null>(null)
async function find() {
  const q = looking.value.trim()
  if (!q) { found.value = null; return }
  busy.value = 'find'
  try { found.value = await $fetch<OfficeProspect[]>('/api/admin/scouts/find', { method: 'POST', body: { q } }) }
  catch (e) { toast.add({ title: asApiError(e)?.data?.statusMessage ?? 'That didn\'t work. Try again.', color: 'error' }) }
  finally { busy.value = '' }
}
const listed = computed(() => found.value ?? data.value?.prospects ?? [])

/* ---- cleared for good, when the person asks (#1139) ---- */
const clearing = ref<OfficeProspect | null>(null)
const typed = ref('')
async function clear() {
  const p = clearing.value
  if (!p || !await run('clear', () => $fetch(`/api/admin/scouts/prospects/${p.id}/clear`, { method: 'POST', body: { expectName: p.name } }), `${p.name} is cleared`)) return
  clearing.value = null
  found.value = found.value?.filter(x => x.id !== p.id) ?? null
}
const longDay = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const reading = ref<OfficeProspect | null>(null)
const columns = [{ accessorKey: 'name', header: 'Prospect' }, { accessorKey: 'area', header: 'Area' }, { accessorKey: 'scout', header: 'Scout' }, { accessorKey: 'status', header: 'Status' }, { accessorKey: 'visits', header: 'Visits' }, { accessorKey: 'pack', header: 'Pack' }, { accessorKey: 'foundAt', header: 'Found' }]
const mapLink = (p: { lat: number, lng: number }) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`

/* ---- its pack ---- */
const opened = ref<OfficeProspect | null>(null)
const parts = (p: OfficeProspect) => packItems(p.pack ?? emptyPack(p.category), p.photos, data.value!.packRules).filter(i => i.needed)
const packWords = (p: OfficeProspect) => p.pack?.submittedAt ? `Sent ${day(p.pack.submittedAt)}` : `${parts(p).filter(i => i.done).length} of ${parts(p).length}`
const answers = computed(() => {
  const k = opened.value?.pack
  if (!k) return []
  const said = (v: string | null | undefined) => v || 'Not said'
  return [
    { label: 'What a guest buys', value: said(k.kind && PACK_KINDS[k.kind]) }, { label: 'How it is booked', value: said(k.bookingMode && PACK_MODES[k.bookingMode].label) }, { label: 'Water or tour', value: said(k.outing && PACK_OUTINGS[k.outing]) },
    { label: 'What they charge', value: said(k.rates.map(r => `${r.label}: ${rateWords(r)}`).join('\n')) }, { label: 'What is included', value: said(k.included.join('\n')) }, { label: 'In their own words', value: said(k.words) },
    { label: 'Days', value: said(packDayWords(k.days)) }, { label: 'Places each time', value: said(k.places?.toString()) }, { label: 'Notice', value: k.noticeHours == null ? 'Not said' : noticeWords(k.noticeHours) }, { label: 'Where guests meet', value: k.meeting ? [k.meetingNote, pinWords(k.meeting)].filter(Boolean).join('\n') : 'Not said' }
  ]
})
const photoWords = (x: OfficeProspect['photos'][number]) => x.kind === 'photo' ? `By ${x.takenBy ?? opened.value?.scout ?? 'the scout'}` : PHOTO_KINDS[x.kind]
</script>

<template>
  <div class="space-y-6 p-4 sm:p-6">
    <div>
      <h1 class="text-xl font-semibold text-highlighted">Scouts</h1>
      <p class="max-w-3xl text-sm text-muted">Scouts find businesses that could sell with us, area by area. A scout sees their own prospects and nothing else: no guests, no money, no other scout's work.</p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else>
      <UCard>
        <template #header>
          <div class="flex items-center justify-between gap-3">
            <h2 class="font-semibold text-highlighted">Areas</h2>
            <UButton icon="i-lucide-plus" label="Open an area" size="sm" @click="edit('new')" />
          </div>
        </template>
        <p v-if="!areas.length" class="text-sm text-muted">None yet. Open the first one, then put a scout on it.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="a in areas" :key="a.id" class="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_16rem_11rem] sm:items-center">
            <div>
              <p class="font-medium text-highlighted">{{ a.name }} <UBadge v-if="!a.open" label="Closed" color="neutral" variant="subtle" size="sm" /></p>
              <p class="text-sm text-muted">{{ a.radiusMetres / 1000 }} km around {{ pinWords(a) }} · {{ a.prospects }} {{ a.prospects === 1 ? 'prospect' : 'prospects' }}</p>
            </div>
            <USelectMenu :model-value="a.scouts" :items="scouts.map(s => ({ id: s.id, label: s.name }))" value-key="id" multiple :placeholder="scouts.length ? 'Nobody works it yet' : 'Invite a scout first'" :disabled="!scouts.length || busy === `scouts-${a.id}`" :aria-label="`Scouts on ${a.name}`" class="w-full" @update:model-value="ids => setScouts(a, ids)" />
            <div class="flex gap-2 sm:justify-end">
              <UButton label="Edit" color="neutral" variant="outline" size="sm" :aria-label="`Edit ${a.name}`" @click="edit(a)" />
              <UButton :label="a.open ? 'Close' : 'Open again'" color="neutral" variant="outline" size="sm" :loading="busy === `turn-${a.id}`" :aria-label="`${a.open ? 'Close' : 'Open again'}: ${a.name}`" @click="turn(a)" />
            </div>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">People</h2></template>
        <form class="flex flex-col gap-2 sm:flex-row sm:items-end" @submit.prevent="invite">
          <UFormField label="Invite a scout by email" class="grow sm:max-w-sm"><UInput v-model="email" type="email" autocomplete="off" placeholder="name@example.com" class="w-full" /></UFormField>
          <UButton type="submit" label="Send the invitation" :loading="busy === 'invite'" :disabled="!email.trim()" />
        </form>
        <ul v-if="scouts.length || data?.invited.length" class="mt-4 divide-y divide-default">
          <li v-for="s in scouts" :key="s.id" class="flex flex-wrap items-center justify-between gap-3 py-3">
            <div class="min-w-0">
              <p class="font-medium text-highlighted">{{ s.name }}</p>
              <p class="break-words text-sm text-muted">{{ s.email }} · {{ s.prospects }} {{ s.prospects === 1 ? 'prospect' : 'prospects' }}{{ s.lastVisit ? ` · last visit ${day(s.lastVisit)}` : '' }}</p>
            </div>
            <UButton label="Remove" color="error" variant="ghost" size="sm" :aria-label="`Remove ${s.name}`" @click="leaving = s" />
          </li>
          <li v-for="i in data?.invited ?? []" :key="i.id" class="py-3 text-sm text-muted">{{ i.email }} · invited, until {{ day(i.until) }}</li>
        </ul>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Prospects<template v-if="data?.prospectsInAll"> ({{ data.prospectsInAll }})</template></h2></template>
        <p v-if="!data?.prospects.length" class="text-sm text-muted">None found yet.</p>
        <template v-else>
          <form class="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end" @submit.prevent="find">
            <UFormField label="Find one by name or phone number" class="grow sm:max-w-sm"><UInput v-model="looking" type="search" autocomplete="off" class="w-full" /></UFormField>
            <UButton type="submit" label="Find" class="self-start sm:self-auto" color="neutral" variant="outline" :loading="busy === 'find'" />
            <UButton v-if="found" label="Show all" class="self-start sm:self-auto" color="neutral" variant="ghost" @click="looking = ''; found = null" />
          </form>
          <p v-if="found" class="mb-3 text-sm text-muted" role="status">{{ found.length }} found.</p>
          <p v-else-if="data.prospectsInAll > data.prospects.length" class="mb-3 text-sm text-muted">{{ data.prospects.length }} shown: packs sent to us first, then the newest.</p>
          <div v-if="listed.length"  class="overflow-x-auto" tabindex="0" role="region" aria-label="Prospects">
            <UTable :data="listed" :columns="columns" class="min-w-[46rem]">
              <template #name-cell="{ row }">
                <p class="font-medium text-highlighted">{{ row.original.name }}</p>
                <p class="text-sm">{{ categoryName(row.original.category, data!.categories) }} · <a :href="mapLink(row.original)" target="_blank" rel="noopener" class="underline">map</a></p>
                <AtlasContact v-if="row.original.hasContact" :key="row.original.id" :url="`/api/admin/scouts/prospects/${row.original.id}/contact`" :name="row.original.name" />
              </template>
              <template #visits-cell="{ row }"><UButton v-if="row.original.visits.length || row.original.note" :label="row.original.visits.length ? String(row.original.visits.length) : 'Note'" color="neutral" variant="outline" size="xs" :aria-label="`${row.original.visits.length || 'Note'}: visits and note of ${row.original.name}`" @click="reading = row.original" /><span v-else>0</span></template>
              <template #pack-cell="{ row }"><UButton v-if="row.original.pack || row.original.photos.length" :label="packWords(row.original)" :color="row.original.pack?.submittedAt ? 'success' : 'neutral'" variant="outline" size="xs" :aria-label="`${packWords(row.original)}: ${row.original.name}'s pack`" @click="opened = row.original" /><span v-else>Not started</span></template>
              <template #scout-cell="{ row }">{{ row.original.scout ?? 'Someone who left' }}</template>
              <template #status-cell="{ row }">{{ PROSPECT_STATUSES[row.original.status] }}</template>
              <template #foundAt-cell="{ row }">
                <p class="whitespace-nowrap">{{ day(row.original.foundAt) }}</p>
                <p class="w-24 whitespace-normal text-sm">kept until {{ longDay(row.original.keptUntil) }}</p>
                <UButton label="Clear" color="error" variant="ghost" size="xs" class="-ml-2" :aria-label="`Clear ${row.original.name}`" @click="typed = ''; clearing = row.original" />
              </template>
            </UTable>
          </div>
          <p class="mt-3 text-sm text-muted">After that day a business is deleted by itself. How long that is: <ULink :to="`/admin/${useRoute().params.tenant_slug}/system/guests`" class="underline">System → Guests and data</ULink>.</p>
        </template>
      </UCard>

      <AdminRuleSettings group="scouts" />
      <AdminRuleSettings group="field-reports" />
      <FieldReportOwners />
      <AdminRuleSettings group="scout-packs" />
    </template>

    <UModal :open="!!editing" :title="editing === 'new' ? 'Open an area' : 'Edit the area'" description="A place on the map and how far around it a scout works." @update:open="v => { if (!v) editing = null }">
      <template #body>
        <form id="area-form" class="space-y-4" @submit.prevent="saveArea">
          <UFormField label="Name"><UInput v-model="form.name" :maxlength="AREA_LIMITS.name" class="w-full" /></UFormField>
          <UFormField label="Pin" help="In Google Maps, right-click the middle of the area and click the two numbers to copy them."><UInput v-model="form.pin" placeholder="6.20361, 0.08912" class="w-full" /></UFormField>
          <UFormField label="Radius in km"><UInputNumber v-model="form.km" :min="AREA_LIMITS.radiusMin / 1000" :max="AREA_LIMITS.radiusMax / 1000" :step="0.5" :step-snapping="false" class="w-full" /></UFormField>
          <p v-if="tried && formProblem" class="text-sm text-error" role="alert">{{ formProblem }}</p>
        </form>
      </template>
      <template #footer><UButton type="submit" form="area-form" :label="editing === 'new' ? 'Open the area' : 'Save'" :loading="busy === 'area'" /><UButton label="Cancel" color="neutral" variant="ghost" @click="editing = null" /></template>
    </UModal>

    <UModal :open="!!reading" :title="reading?.name ?? ''" description="What the scout wrote, and every visit." @update:open="v => { if (!v) reading = null }">
      <template #body>
        <p v-if="reading?.note" class="mb-4 whitespace-pre-line">{{ reading.note }}</p>
        <p v-if="!reading?.visits.length" class="text-sm text-muted">Not visited yet.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="v in reading.visits" :key="v.id" class="py-3 first:pt-0 last:pb-0">
            <p class="font-medium text-highlighted">{{ VISIT_OUTCOMES[v.outcome].label }}, {{ day(v.visitedAt) }}</p>
            <p v-if="v.note" class="whitespace-pre-line text-sm text-muted">{{ v.note }}</p>
          </li>
        </ul>
      </template>
    </UModal>

    <UModal :open="!!opened" :title="opened ? `${opened.name}'s pack` : ''" :description="opened?.pack?.submittedAt ? `Sent ${day(opened.pack.submittedAt)}.` : 'Not sent yet: the scout is still filling it in.'" :ui="{ content: 'sm:max-w-2xl' }" @update:open="v => { if (!v) opened = null }">
      <template #body>
        <dl v-if="answers.length" class="grid gap-x-4 gap-y-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <template v-for="a in answers" :key="a.label"><dt class="text-sm text-muted">{{ a.label }}</dt><dd class="whitespace-pre-line break-words">{{ a.value }}</dd></template>
        </dl>
        <ul v-if="opened?.photos.length" class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <li v-for="(x, i) in opened.photos" :key="x.id"><a :href="`/api/admin/scouts/photos/${x.id}`" target="_blank" rel="noopener"><img :src="`/api/admin/scouts/photos/${x.id}`" :alt="`${PHOTO_KINDS[x.kind]} ${i + 1} of ${opened.name}`" loading="lazy" class="aspect-[4/3] w-full rounded-md bg-muted object-cover"></a><p class="mt-1 text-sm text-muted">{{ photoWords(x) }}</p></li>
        </ul>
      </template>
    </UModal>

    <UModal :open="!!clearing" :title="`Clear ${clearing?.name ?? ''} for good?`" description="This can't be undone." @update:open="v => { if (!v) clearing = null }">
      <template #body>
        <p class="mb-4">Its contact, pin, notes, visits, pack and photos are deleted, papers included. Do this when the business asks. Then ask its scout to delete any picture left on their phone, and not to add it again.</p>
        <UFormField label="Type CLEAR to go ahead"><UInput v-model="typed" autocomplete="off" class="w-40" /></UFormField>
      </template>
      <template #footer><UButton label="Clear" color="error" :disabled="typed.trim().toUpperCase() !== 'CLEAR'" :loading="busy === 'clear'" @click="clear" /><UButton label="Keep" color="neutral" variant="ghost" @click="clearing = null" /></template>
    </UModal>

    <UModal :open="!!leaving" :title="`Remove ${leaving?.name ?? ''}?`" description="They stop being a scout at once. Their prospects stay here, with their name on them." @update:open="v => { if (!v) leaving = null }">
      <template #footer><UButton label="Remove" color="error" :loading="busy === 'remove'" @click="remove" /><UButton label="Go back" color="neutral" variant="ghost" @click="leaving = null" /></template>
    </UModal>
  </div>
</template>
