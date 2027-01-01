<script setup lang="ts">
/**
 * System → Starter places (#1306, D482, D483): open data brought in for scouts
 * to check, how much is left, and the places they proved, which are ours.
 * When we are done with the open data, all of it is deleted here. Sys-admins
 * only. docs/manual/84-starter-places.md
 */
import { PLACE_USES, type PlaceUse } from '../../../../../../shared/utils/starter'
import type { StarterOffice } from '../../../../../../server/utils/starter'

const { data, error, refresh } = await useFetch<StarterOffice>('/api/admin/starter', { key: 'admin-starter' })
const n = (x: number) => x.toLocaleString('en-GB')
const day = (iso: string | Date) => formatDate(new Date(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' })
const uses = Object.keys(PLACE_USES) as PlaceUse[]
const settled = computed(() => data.value?.settled ?? {})
const proved = computed(() => (settled.value.place ?? 0) + (settled.value.prospect ?? 0))
const anything = computed(() => !!data.value && (data.value.waitingInAll > 0 || Object.keys(settled.value).length > 0))
const running = computed(() => data.value?.run?.state === 'running')

/* While they come in, the page follows */
let timer: ReturnType<typeof setInterval> | undefined
watch(running, (on) => {
  clearInterval(timer)
  if (on && import.meta.client) timer = setInterval(() => refresh(), 5000)
}, { immediate: true })
onBeforeUnmount(() => clearInterval(timer))

const busy = ref(false)
const said = ref('')
const problem = ref('')
async function run(work: () => Promise<string>) {
  if (busy.value) return
  busy.value = true
  said.value = problem.value = ''
  try {
    said.value = await work()
    await refresh()
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t work. Try again in a moment.' }
  busy.value = false
}
const bringIn = () => run(async () => {
  await $fetch('/api/admin/starter/import', { method: 'POST' })
  return 'They are coming in. It takes about five minutes; you can leave this page.'
})

/* Letting go of some */
const ALL = 'everywhere'
const dropping = ref<{ use: PlaceUse, region: string } | null>(null)
const regions = computed(() => [{ value: ALL, label: 'All of Ghana' }, ...(data.value?.regions ?? []).filter(r => r.region).map(r => ({ value: r.region, label: r.region }))])
const dropOpen = computed({ get: () => !!dropping.value, set: (v) => { if (!v) dropping.value = null } })
const drop = () => run(async () => {
  const { use, region } = dropping.value!
  const r = await $fetch('/api/admin/starter/drop', { method: 'POST', body: { use, region: region === ALL ? null : region } })
  dropping.value = null
  return `${n(r.dropped)} dropped.`
})

/* Done with all of it */
const finishing = ref(false)
const reason = ref('')
const finish = () => run(async () => {
  await $fetch('/api/admin/starter/finish', { method: 'POST', body: { reason: reason.value } })
  finishing.value = false
  reason.value = ''
  return 'The open data is deleted. What scouts proved is all there is now.'
})

/* Ours */
type Ours = StarterOffice['ours'][number]
const find = ref('')
const SHOWN = 100
const found = computed(() => (data.value?.ours ?? []).filter(p => `${p.name} ${p.area} ${PLACE_USES[p.use].label}`.toLowerCase().includes(find.value.trim().toLowerCase())))
const editing = ref<{ id: string, name: string, use: PlaceUse } | null>(null)
const useItems = uses.map(u => ({ value: u, label: PLACE_USES[u].one }))
const patch = (p: Ours, body: object, done: string) => run(async () => {
  await $fetch(`/api/admin/starter/places/${p.id}`, { method: 'PATCH', body })
  editing.value = null
  return done
})
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Starter places</h1>
      <p class="max-w-3xl text-sm text-muted">Open data to begin from: places all over Ghana that nobody here has checked. Guests never see it. When a scout proves one, our own record takes its place and what the open data said is deleted.</p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data">
      <p v-if="said" role="status" class="text-sm font-medium text-success">{{ said }}</p>
      <UAlert v-if="problem" color="error" variant="subtle" role="alert" :description="problem" />

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Bring them in</h2></template>
        <div class="space-y-3 text-sm">
          <p v-if="running" role="status">Coming in: <b class="tabular-nums text-highlighted">{{ n(data.run!.added) }}</b> so far, from {{ n(data.run!.pages) }} pages.</p>
          <p v-else-if="data.run?.state === 'stopped'" class="font-medium text-warning">The last time stopped after {{ n(data.run.pages) }} pages. {{ data.run.problem ?? 'The server was restarted. Start again: what came in stays.' }}</p>
          <p v-else-if="data.run" class="text-muted">Last brought in on {{ day(data.run.startedAt) }}: {{ n(data.run.added) }} places we have a use for.</p>
          <p v-else class="text-muted">Nothing is in yet. It keeps up to 17,500 places and towns, in about five minutes.</p>
          <UButton :label="data.run ? 'Bring in what changed since' : 'Bring in the starter places'" icon="i-lucide-download" :disabled="running" :loading="busy" @click="bringIn" />
          <p class="text-muted">From <a href="https://placesgh.dev" target="_blank" rel="noopener" class="underline">PlacesGH</a>, © OpenStreetMap contributors and others, under the <a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener" class="underline">Open Database Licence</a>. Phone numbers and photos aren't brought in: scouts ask for those there. Doing it again never brings back one that is settled.</p>
        </div>
      </UCard>

      <UCard v-if="anything">
        <template #header><h2 class="font-semibold text-highlighted">How far we are</h2></template>
        <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div><dt class="text-sm text-muted">Left to check</dt><dd class="text-2xl font-semibold tabular-nums text-highlighted">{{ n(data.waitingInAll) }}</dd></div>
          <div><dt class="text-sm text-muted">Proved, now ours</dt><dd class="text-2xl font-semibold tabular-nums text-highlighted">{{ n(proved) }}</dd></div>
          <div><dt class="text-sm text-muted">Not there</dt><dd class="text-2xl font-semibold tabular-nums text-highlighted">{{ n(settled.not_there ?? 0) }}</dd></div>
          <div><dt class="text-sm text-muted">Doubles, or had already</dt><dd class="text-2xl font-semibold tabular-nums text-highlighted">{{ n((settled.double ?? 0) + (settled.have_it ?? 0)) }}</dd></div>
        </dl>
        <ul class="mt-6 divide-y divide-default">
          <li v-for="u in uses" :key="u" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
            <span class="min-w-0"><span class="block font-medium text-highlighted">{{ PLACE_USES[u].label }}</span><span class="block text-sm text-muted">{{ PLACE_USES[u].help }}</span></span>
            <span class="flex items-center gap-3"><span class="tabular-nums text-highlighted">{{ n(data.waiting[u]) }}</span><UButton v-if="data.waiting[u]" size="sm" color="neutral" variant="outline" label="Drop" :aria-label="`Drop ${PLACE_USES[u].label.toLowerCase()}`" @click="dropping = { use: u, region: ALL }" /></span>
          </li>
        </ul>
        <p v-if="settled.dropped" class="text-sm text-muted">{{ n(settled.dropped) }} were dropped without a visit.</p>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="font-semibold text-highlighted">Our places ({{ n(data.oursInAll) }})</h2>
            <UInput v-if="data.ours.length" v-model="find" icon="i-lucide-search" placeholder="Name, area or what it is" aria-label="Find a place of ours" class="w-full sm:w-64" />
          </div>
        </template>
        <p v-if="!data.ours.length" class="text-sm text-muted">None yet. They come as scouts tap <b>Places to check</b> on their phones and prove one. Guests can then type its name to start from it or go to it.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="p in found.slice(0, SHOWN)" :key="p.id" class="py-3 first:pt-0 last:pb-0">
            <form v-if="editing?.id === p.id" class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_16rem_auto] sm:items-end" @submit.prevent="patch(p, { name: editing.name, use: editing.use }, 'Saved.')">
              <UFormField label="Name"><UInput v-model="editing.name" class="w-full" :maxlength="100" /></UFormField>
              <UFormField label="What it is"><USelect v-model="editing.use" :items="useItems" class="w-full" /></UFormField>
              <div class="flex gap-2"><UButton type="submit" label="Save" :loading="busy" /><UButton label="Cancel" color="neutral" variant="ghost" @click="editing = null" /></div>
            </form>
            <div v-else class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span class="min-w-0"><span class="block break-words font-medium" :class="p.off ? 'text-muted line-through' : 'text-highlighted'">{{ p.name }}</span><span class="block text-sm text-muted">{{ PLACE_USES[p.use].one }}, {{ p.area }} · {{ p.off ? 'taken off' : `${p.scout ?? 'someone who left'} stood there on ${day(p.provedAt)}` }}</span></span>
              <span class="flex flex-wrap gap-2">
                <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-map-pin" label="Map" :aria-label="`${p.name} on Google Maps`" :to="`https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`" target="_blank" external />
                <UButton v-if="!p.off" size="sm" color="neutral" variant="ghost" label="Change" :aria-label="`Change ${p.name}`" @click="editing = { id: p.id, name: p.name, use: p.use }" />
                <UButton size="sm" :color="p.off ? 'neutral' : 'error'" variant="ghost" :label="p.off ? 'Put back' : 'Take off'" :aria-label="`${p.off ? 'Put back' : 'Take off'} ${p.name}`" :disabled="busy" @click="patch(p, { off: !p.off }, p.off ? `${p.name} is back.` : `${p.name} is off our map.`)" />
              </span>
            </div>
          </li>
        </ul>
        <p v-if="found.length > SHOWN" class="mt-3 text-sm text-muted">The newest {{ SHOWN }} of {{ n(found.length) }}. Type to find another.</p>
      </UCard>

      <AdminRuleSettings group="starter" />

      <UCard v-if="anything || data.run">
        <template #header><h2 class="font-semibold text-highlighted">Finish with the open data</h2></template>
        <div class="space-y-3 text-sm">
          <p class="max-w-3xl text-muted">When the scouts are done, delete every row of it. Only our own places and prospects are left, and nothing we have comes from it any more.</p>
          <UButton color="error" variant="outline" label="Delete all the starter places" :disabled="running" @click="finishing = true" />
        </div>
      </UCard>
    </template>

    <UModal v-model:open="dropOpen" title="Drop these?" description="They leave the scouts' phones without a visit, and don't come back with the next import.">
      <template #body>
        <div v-if="dropping" class="space-y-4">
          <p class="font-medium text-highlighted">{{ PLACE_USES[dropping.use].label }}</p>
          <UFormField label="Where"><USelect v-model="dropping.region" :items="regions" class="w-full" /></UFormField>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex justify-end gap-2"><UButton label="Keep them" color="neutral" variant="ghost" @click="dropping = null" /><UButton label="Drop them" color="error" :loading="busy" @click="drop" /></div>
        </div>
      </template>
    </UModal>
    <UModal v-model:open="finishing" title="Delete all the starter places?" description="This can't be undone. What scouts proved stays.">
      <template #body>
        <form class="space-y-4" @submit.prevent="finish">
          <p v-if="data?.waitingInAll" class="text-sm">{{ n(data.waitingInAll) }} haven't been checked. They go too.</p>
          <UFormField label="Why" required><UInput v-model="reason" class="w-full" :maxlength="300" placeholder="The scouts are done" /></UFormField>
          <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
          <div class="flex justify-end gap-2"><UButton label="Keep them" color="neutral" variant="ghost" @click="finishing = false" /><UButton type="submit" label="Delete them all" color="error" :disabled="reason.trim().length < 3" :loading="busy" /></div>
        </form>
      </template>
    </UModal>
  </div>
</template>
