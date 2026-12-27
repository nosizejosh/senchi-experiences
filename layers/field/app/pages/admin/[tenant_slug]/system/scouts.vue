<script setup lang="ts">
/**
 * System → Scouts (#1102, D441, D442): the areas scouts work, who works
 * them, invitations, and every prospect found. Sys-admins only (the server's
 * System guard and each route check). docs/manual/43-scouts.md
 */
import { AREA_LIMITS, parsePin, pinWords, PROSPECT_CATEGORIES, PROSPECT_STATUSES, VISIT_OUTCOMES } from '../../../../../shared/utils/scouts'
import type { OfficeArea, OfficeProspect, OfficeScout } from '../../../../../server/utils/scoutOffice'

const toast = useToast()
const { data, refresh, error } = await useFetch<{ areas: OfficeArea[], scouts: OfficeScout[], invited: Array<{ id: string, email: string, until: string }>, prospects: OfficeProspect[], prospectsInAll: number }>('/api/admin/scouts', { key: 'admin-scouts' })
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

const reading = ref<OfficeProspect | null>(null)
const columns = [{ accessorKey: 'name', header: 'Prospect' }, { accessorKey: 'area', header: 'Area' }, { accessorKey: 'scout', header: 'Scout' }, { accessorKey: 'status', header: 'Status' }, { accessorKey: 'visits', header: 'Visits' }, { accessorKey: 'foundAt', header: 'Found' }]
const mapLink = (p: OfficeProspect) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`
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
          <p v-if="data.prospectsInAll > data.prospects.length" class="mb-3 text-sm text-muted">The newest {{ data.prospects.length }}.</p>
          <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Prospects">
            <UTable :data="data.prospects" :columns="columns" class="min-w-[44rem]">
              <template #name-cell="{ row }">
                <p class="font-medium text-highlighted">{{ row.original.name }}</p>
                <p class="text-sm">{{ PROSPECT_CATEGORIES[row.original.category] }} · <a :href="mapLink(row.original)" target="_blank" rel="noopener" class="underline">map</a></p>
                <p v-if="row.original.contactName || row.original.contactPhone" class="text-sm">{{ [row.original.contactName, row.original.contactPhone].filter(Boolean).join(', ') }}</p>
              </template>
              <template #visits-cell="{ row }"><UButton v-if="row.original.visits.length || row.original.note" :label="row.original.visits.length ? String(row.original.visits.length) : 'Note'" color="neutral" variant="outline" size="xs" :aria-label="`Visits and note: ${row.original.name}`" @click="reading = row.original" /><span v-else>0</span></template>
              <template #scout-cell="{ row }">{{ row.original.scout ?? 'Someone who left' }}</template>
              <template #status-cell="{ row }">{{ PROSPECT_STATUSES[row.original.status] }}</template>
              <template #foundAt-cell="{ row }">{{ day(row.original.foundAt) }}</template>
            </UTable>
          </div>
        </template>
      </UCard>

      <AdminRuleSettings group="scouts" />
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

    <UModal :open="!!leaving" :title="`Remove ${leaving?.name ?? ''}?`" description="They stop being a scout at once. Their prospects stay here, with their name on them." @update:open="v => { if (!v) leaving = null }">
      <template #footer><UButton label="Remove" color="error" :loading="busy === 'remove'" @click="remove" /><UButton label="Go back" color="neutral" variant="ghost" @click="leaving = null" /></template>
    </UModal>
  </div>
</template>
