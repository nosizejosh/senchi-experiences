<script setup lang="ts">
/** The starter places' card in System → Scouts (#1306, D482): what we hold of PlacesGH's list, read it again, take it all out. docs/manual/43-scouts.md */
import { BASE_CREDIT, BASE_GROUPS, BASE_READ_FAILURES, type BaseGroup } from '../../shared/utils/basePlaces'
import type { BaseOffice } from '../../server/utils/basePlaces'

const toast = useToast()
const { data: first, error } = await useFetch<BaseOffice>('/api/admin/base-places', { key: 'admin-base-places' })
const data = ref(first.value)
/** The last good answer stays when one goes missing on the way, and the next is still asked for */
async function refresh() {
  try { data.value = await $fetch<BaseOffice>('/api/admin/base-places') }
  catch { /* asked again in 5 seconds while it reads */ }
}
const n = (x: number) => x.toLocaleString('en-GB')
const when = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const rows = computed(() => data.value ? [...(Object.keys(BASE_GROUPS) as BaseGroup[]).map(g => ({ label: BASE_GROUPS[g], n: data.value!.held[g] })), { label: 'Landmarks and services, kept for later', n: data.value.held.other }, { label: 'Towns and neighbourhoods, kept for later', n: data.value.held.towns }] : [])
const lastWords = computed(() => {
  const l = data.value?.last
  if (!l) return 'Not read yet.'
  const by = l.by ? ` by ${l.by}` : ''
  if (l.status === 'removed') return `Taken out on ${when(l.at)}${by}.`
  if (l.status === 'done') return `Last read on ${when(l.at)}${by || ', by the monthly job'}: ${n(l.added)} new, ${n(l.changed)} changed, ${n(l.gone)} gone from their list${l.skipped ? `, ${n(l.skipped)} we couldn't read` : ''}.`
  return `The last try, on ${when(l.at)}, didn't finish. ${l.reason ? BASE_READ_FAILURES[l.reason] : 'It was stopped.'} Nothing was changed.`
})

const busy = ref('')
async function run(key: string, work: () => Promise<unknown>, done: string) {
  busy.value = key
  try {
    await work()
    toast.add({ title: done, color: 'success' })
    return true
  }
  catch (e) {
    toast.add({ title: asApiError(e)?.data?.statusMessage ?? 'That didn\'t work. Try again.', color: 'error' })
    return false
  }
  finally {
    await refresh()
    busy.value = ''
  }
}
const read = () => run('read', () => $fetch('/api/admin/base-places/read', { method: 'POST' }), 'Reading PlacesGH\'s list')
const taking = ref(false)
const typed = ref('')
async function takeOut() {
  if (await run('remove', () => $fetch('/api/admin/base-places/remove', { method: 'POST', body: { confirm: 'TAKE OUT' } }), 'All of it is taken out')) taking.value = false
}
// While it reads, the page follows it
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => { timer = setInterval(() => { if (data.value?.reading && document.visibilityState === 'visible') void refresh() }, 5000) })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="font-semibold text-highlighted">Starter places</h2>
        <UButton icon="i-lucide-download" :label="data?.held.all ? 'Read it again' : 'Read PlacesGH\'s list'" size="sm" :loading="busy === 'read' || !!data?.reading" :disabled="!data" @click="read" />
      </div>
    </template>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />
    <template v-else-if="data">
      <p class="max-w-3xl text-sm text-muted">Places in Ghana from a public list, for scouts to go and check. They are never sold, shown to guests or counted in the atlas: only what a scout finds is.</p>
      <p class="mt-3 text-sm" role="status">{{ data.reading ? 'Reading now. It takes about ten minutes, and you can leave this page.' : lastWords }}</p>
      <p v-if="data.reading" class="text-sm text-muted">{{ n(data.reading.soFar) }} so far.</p>
      <template v-if="data.held.all">
        <dl class="mt-4 grid max-w-xl grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-2 text-sm">
          <template v-for="r in rows" :key="r.label"><dt class="text-muted">{{ r.label }}</dt><dd class="text-right tabular-nums">{{ n(r.n) }}</dd></template>
          <dt class="text-muted">Prospects a scout started from one</dt><dd class="text-right tabular-nums">{{ n(data.started) }}</dd>
        </dl>
        <UButton label="Take it all out" color="error" variant="ghost" size="sm" class="mt-4 -ml-2" @click="typed = ''; taking = true" />
      </template>
      <p class="mt-4 text-sm text-muted">From {{ BASE_CREDIT.words }} Parts also come from Overture Maps and the Ministry of Health. <template v-for="(l, i) in BASE_CREDIT.links" :key="l.url"><template v-if="i"> · </template><a :href="l.url" target="_blank" rel="noopener" class="underline">{{ l.label }}</a></template></p>
    </template>

    <UModal v-model:open="taking" title="Take every starter place out?" description="Scouts see none of them until you read the list again.">
      <template #body>
        <p class="mb-4">What scouts have found stays, and none of those places is offered again if you read the list later. The monthly reading stops until you do.</p>
        <UFormField label="Type TAKE OUT to go ahead"><UInput v-model="typed" autocomplete="off" class="w-40" /></UFormField>
      </template>
      <template #footer><UButton label="Take it all out" color="error" :disabled="typed.trim().toUpperCase() !== 'TAKE OUT'" :loading="busy === 'remove'" @click="takeOut" /><UButton label="Keep it" color="neutral" variant="ghost" @click="taking = false" /></template>
    </UModal>
  </UCard>
</template>
