<script setup lang="ts">
/**
 * System → Atlas (#1109, D453 to D455): every experience we know of, and
 * where there isn't enough to do. The filters are in the address, so a gap
 * can be kept or sent. Contacts are never on this page. Sys-admins only (the
 * server's System guard and each route check). docs/manual/77-atlas.md
 */
import { ATLAS_SOURCES, ATLAS_STAGE_WORDS, ATLAS_STAGES, ATLAS_TEXT, nameKey, type AtlasCategory, type AtlasCoverage, type AtlasStage, type CoverCell } from '../../../../../../shared/utils/atlas'
import { categoryName, parsePin } from '../../../../../../shared/utils/scouts'
import type { AtlasLine } from '../../../../../../server/utils/atlas'

interface Data { entries: AtlasLine[], categories: AtlasCategory[], areas: Array<{ id: string, name: string, open: boolean }>, limits: { located: number | null, bookable: number | null }, coverage: AtlasCoverage, pairs: Array<{ a: AtlasLine, b: AtlasLine, by: 'phone' | 'name' }>, pairsInAll: number, unlisted: Array<{ id: string, name: string }> }
const route = useRoute()
const toast = useToast()
const { data, error, refresh } = await useFetch<Data>('/api/admin/atlas', { key: 'admin-atlas' })
/** Guests who asked to be told when it can be booked (#1128, D516): how many, never who */
const { data: asked, refresh: readAsked } = await useFetch<{ entries: Record<string, { asked: number, wanted: boolean }>, days: number }>('/api/admin/guide/asked', { key: 'admin-guide-asked', default: () => ({ entries: {}, days: 0 }) })
const wantedOf = (e: AtlasLine) => asked.value.entries[e.id]
const base = computed(() => route.path.replace(/\/$/, ''))
const failed = (e: unknown, title: string) => toast.add({ title, description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' })
const busy = ref('')
async function run<T>(key: string, work: () => Promise<T>, no: string): Promise<T | null> {
  busy.value = key
  try {
    const r = await work()
    await refresh()
    return r
  }
  catch (e) { failed(e, no); return null }
  finally { busy.value = '' }
}

/* ---- the filters, in the address ---- */
const q = (k: string) => computed({ get: () => typeof route.query[k] === 'string' ? route.query[k] as string : 'any', set: (v: string) => { void navigateTo({ query: { ...route.query, [k]: v === 'any' ? undefined : v } }, { replace: true }) } })
const [stage, area, kind] = [q('stage'), q('area'), q('kind')]
const find = ref(typeof route.query.find === 'string' ? route.query.find : '')
const categories = computed(() => data.value?.categories ?? [])
const kindName = (key: string) => categoryName(key, categories.value)
const live = computed(() => categories.value.filter(c => !c.retired))
const kinds = computed(() => live.value.map(c => ({ value: c.key, label: c.name })))
const openAreas = computed(() => new Set((data.value?.areas ?? []).filter(a => a.open).map(a => a.id)))
const shown = computed(() => (data.value?.entries ?? []).filter(e =>
  (stage.value === 'any' || (stage.value === 'found' ? e.stage !== 'heard' : e.stage === stage.value))
  && (kind.value === 'any' || e.category === kind.value)
  && (area.value === 'any' || (area.value === 'none' ? !openAreas.value.has(e.areaId ?? '') : e.areaId === area.value))
  && (!nameKey(find.value) || nameKey(e.name).includes(nameKey(find.value)))).toReversed()
  // What guests are waiting for comes first, the most asked of all on top; the rest stay newest first
  .sort((a, b) => (wantedOf(b)?.wanted ? wantedOf(b)!.asked : 0) - (wantedOf(a)?.wanted ? wantedOf(a)!.asked : 0)))
const filtered = computed(() => [stage, area, kind].some(f => f.value !== 'any') || !!find.value.trim())
const clear = () => { find.value = ''; return navigateTo({ query: {} }, { replace: true }) }
const PAGE = 50
const most = ref(PAGE)
watch([stage, area, kind, find], () => { most.value = PAGE })

/* ---- the grid ---- */
const cover = computed(() => data.value?.coverage)
const rows = computed(() => (cover.value?.rows[0]?.cells ?? []).map((c, i) => ({ key: c.category, name: kindName(c.category), retired: !!categories.value.find(x => x.key === c.category)?.retired, cells: cover.value!.rows.map(r => ({ areaId: r.areaId, area: r.area, ...r.cells[i]! })) })))
const gapWords = (c: CoverCell) => c.gap === 'located' ? `${data.value!.limits.located! - c.located} more to find` : c.gap === 'bookable' ? `${data.value!.limits.bookable! - c.bookable} more to put on sale` : 'Enough'
const list = useTemplateRef<HTMLElement>('list')
async function open(c: { areaId: string, category: string }) {
  await navigateTo({ query: { area: c.areaId, kind: c.category } }, { replace: true })
  find.value = ''
  await nextTick()
  list.value?.scrollIntoView({ block: 'start' })
  list.value?.focus({ preventScroll: true })
}

/* ---- adding one ---- */
const adding = ref(false)
const blank = () => ({ name: '', category: '', sourceNote: '', pin: '', areaId: 'none', contactName: '', contactPhone: '' })
const form = reactive(blank())
const problem = ref('')
function startAdd() {
  Object.assign(form, blank(), { areaId: openAreas.value.has(area.value) ? area.value : 'none', category: live.value.some(c => c.key === kind.value) ? kind.value : '' })
  problem.value = ''
  adding.value = true
}
async function add() {
  const pin = parsePin(form.pin)
  problem.value = form.name.trim().length < 2 ? 'Give it a name.' : !form.category ? 'Choose what it is.' : form.pin.trim() && !pin ? 'Paste the pin as two numbers, like 6.20361, 0.08912.' : ''
  if (problem.value) return
  const body = { name: form.name, category: form.category, sourceNote: form.sourceNote || null, lat: pin?.lat ?? null, lng: pin?.lng ?? null, areaId: form.areaId === 'none' ? null : form.areaId, contactName: form.contactName || null, contactPhone: form.contactPhone || null }
  const r = await run('add', () => $fetch<{ id: string, merged: boolean }>('/api/admin/atlas', { method: 'POST', body }), 'Not added')
  if (!r) return
  adding.value = false
  toast.add({ title: r.merged ? 'We had it already, so the two are one entry now' : `${form.name.trim()} is in the atlas`, color: 'success', actions: [{ label: 'Open it', to: `${base.value}/${r.id}` }] })
}

/* ---- on sale, in no entry ---- */
const unlistedKind = reactive<Record<string, string>>({})
async function list1(p: { id: string, name: string }) {
  const r = await run(`sale-${p.id}`, () => $fetch('/api/admin/atlas', { method: 'POST', body: { source: 'catalogue', productId: p.id, category: unlistedKind[p.id] } }), 'Not added')
  if (r) toast.add({ title: `${p.name} is in the atlas`, color: 'success' })
}

/* ---- the same thing twice ---- */
async function settle(a: AtlasLine, b: AtlasLine, one: boolean) {
  // The one that has come furthest keeps its page; its answers are read first
  const [into, from] = ATLAS_STAGES.indexOf(b.stage) > ATLAS_STAGES.indexOf(a.stage) ? [b, a] : [a, b]
  const r = await run(`pair-${a.id}-${b.id}`, () => one ? $fetch(`/api/admin/atlas/${from.id}/merge`, { method: 'POST', body: { into: into.id } }) : $fetch(`/api/admin/atlas/${a.id}/apart`, { method: 'POST', body: { from: b.id } }), 'Not saved')
  if (r) toast.add({ title: one ? `${into.name}: one entry now` : 'Kept as two', description: one ? 'You can separate them on its page.' : undefined, color: 'success' })
}

/* ---- the kinds ---- */
const newKind = ref('')
const naming = ref<{ key: string, name: string } | null>(null)
async function addKind() {
  const name = newKind.value.trim()
  if (await run('kind', () => $fetch('/api/admin/atlas/categories', { method: 'POST', body: { name } }), 'Not added')) { newKind.value = ''; toast.add({ title: `${name} is a kind now`, color: 'success' }) }
}
const changeKind = (key: string, body: { name?: string, retired?: boolean }) => run(`kind-${key}`, () => $fetch(`/api/admin/atlas/categories/${key}`, { method: 'PATCH', body }), 'Not saved')
async function rename() {
  if (naming.value && await changeKind(naming.value.key, { name: naming.value.name })) naming.value = null
}

/* ---- the file ---- */
const exporting = ref(false)
const reason = ref('')
async function download() {
  busy.value = 'export'
  try {
    const file = await $fetch<Blob>('/api/admin/atlas/export', { method: 'POST', body: { reason: reason.value, ids: filtered.value ? shown.value.map(e => e.id) : null }, responseType: 'blob' })
    const url = URL.createObjectURL(file)
    Object.assign(document.createElement('a'), { href: url, download: `Atlas ${new Date().toISOString().slice(0, 10)}.csv` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    exporting.value = false
    reason.value = ''
  }
  catch (e) {
    // The answer is a file even when it is a refusal
    const said = (e as { data?: unknown }).data
    const words = said instanceof Blob ? await said.text().then(t => JSON.parse(t).statusMessage as string).catch(() => '') : ''
    toast.add({ title: 'No file', description: words || 'Try again.', color: 'error' })
  }
  finally { busy.value = '' }
}
const stages: Array<{ value: string, label: string }> = [{ value: 'any', label: 'Any stage' }, { value: 'found', label: 'Located and further' }, ...ATLAS_STAGES.map((s: AtlasStage) => ({ value: s, label: ATLAS_STAGE_WORDS[s] }))]
const areaItems = computed(() => (data.value?.areas ?? []).map(a => ({ value: a.id, label: a.open ? a.name : `${a.name} (closed)` })))
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Atlas</h1>
        <p class="max-w-3xl text-sm text-muted">Every experience we know of, from heard of to bookable. Only 82Brands' sys-admins see it.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton icon="i-lucide-download" label="Download" color="neutral" variant="outline" :disabled="!shown.length" @click="exporting = true" />
        <UButton icon="i-lucide-plus" label="Add an experience" @click="startAdd" />
      </div>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="The atlas didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data && cover">
      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">What each area has</h2>
          <p class="text-sm text-muted">{{ cover.cells ? `${cover.covered} of ${cover.cells} covered: at least ${data.limits.located} located and ${data.limits.bookable} bookable. ` : '' }}<NuxtLink :to="`/admin/${route.params.tenant_slug}/system/rules`" class="underline">Rule R23</NuxtLink> says how many.</p>
        </template>
        <p v-if="!cover.rows.length" class="text-sm text-muted">No area is open yet. <NuxtLink :to="`/admin/${route.params.tenant_slug}/system/scouts`" class="underline">Open one in Scouts</NuxtLink>.</p>
        <div v-else class="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" tabindex="0" role="region" aria-label="What each area has, by kind">
          <table class="w-full border-separate border-spacing-1 text-sm">
            <thead><tr><th scope="col" class="w-28 px-2 py-1 text-left font-medium text-muted">Kind</th><th v-for="r in cover.rows" :key="r.areaId" scope="col" class="min-w-44 px-3 py-1 text-left font-medium text-highlighted">{{ r.area }}</th></tr></thead>
            <tbody>
              <tr v-for="k in rows" :key="k.key">
                <th scope="row" class="px-2 text-left font-medium text-highlighted">{{ k.name }}<span v-if="k.retired" class="block text-xs font-normal text-muted">Retired</span></th>
                <td v-for="c in k.cells" :key="c.areaId" class="p-0">
                  <!-- relative: the words for a screen reader stay in the cell, or they stretch the page past its panel -->
                  <button type="button" class="relative flex w-full flex-wrap items-baseline justify-between gap-x-3 rounded-md border px-3 py-2 text-left hover:border-inverted focus-visible:outline-2 focus-visible:outline-primary" :class="c.gap ? 'border-warning/40 bg-warning/10' : 'border-default'" @click="open(c)">
                    <span class="text-highlighted"><span class="sr-only">{{ k.name }}, {{ c.area }}: </span><b class="tabular-nums">{{ c.located }}</b> located · <b class="tabular-nums">{{ c.bookable }}</b> bookable</span>
                    <span class="text-muted">{{ k.retired ? '' : gapWords(c) }}{{ c.heard ? `${k.retired ? '' : ' · '}${c.heard} heard of` : '' }}</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="cover.elsewhere.heard + cover.elsewhere.located" class="mt-3 text-sm text-muted">In no open area: {{ cover.elsewhere.located }} located, {{ cover.elsewhere.bookable }} bookable, {{ cover.elsewhere.heard }} heard of. <NuxtLink :to="{ query: { area: 'none' } }" class="underline">Show them</NuxtLink></p>
      </UCard>

      <UCard v-if="data.pairs.length">
        <template #header><h2 class="font-semibold text-highlighted">The same thing twice?</h2><p class="text-sm text-muted">{{ data.pairsInAll > data.pairs.length ? `${data.pairs.length} of ${data.pairsInAll} shown. ` : '' }}Merging loses nothing, and can be undone on the entry's page.</p></template>
        <ul class="divide-y divide-default">
          <li v-for="p in data.pairs" :key="`${p.a.id}${p.b.id}`" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div class="min-w-0 space-y-1 text-sm">
              <p v-for="e in [p.a, p.b]" :key="e.id"><NuxtLink :to="`${base}/${e.id}`" class="break-words font-medium text-highlighted hover:underline">{{ e.name }}</NuxtLink> <span class="text-muted">{{ kindName(e.category) }}{{ e.area ? `, ${e.area}` : '' }}</span></p>
              <p class="text-muted">{{ p.by === 'phone' ? 'The same phone' : 'Names alike' }}</p>
            </div>
            <div class="flex gap-2"><UButton label="One" size="sm" :loading="busy === `pair-${p.a.id}-${p.b.id}`" :aria-label="`${p.a.name} and ${p.b.name} are one`" @click="settle(p.a, p.b, true)" /><UButton label="Two" size="sm" color="neutral" variant="outline" :disabled="busy === `pair-${p.a.id}-${p.b.id}`" :aria-label="`${p.a.name} and ${p.b.name} are two`" @click="settle(p.a, p.b, false)" /></div>
          </li>
        </ul>
      </UCard>

      <section ref="list" tabindex="-1" aria-labelledby="entries-h" class="scroll-mt-4 space-y-3 outline-none">
        <h2 id="entries-h" class="font-semibold text-highlighted">Experiences ({{ filtered ? `${shown.length} of ${data.entries.length}` : data.entries.length }})</h2>
        <div class="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <UInput v-model="find" type="search" icon="i-lucide-search" placeholder="Find by name" aria-label="Find by name" class="col-span-2 sm:w-56" />
          <USelect v-model="stage" :items="stages" aria-label="Stage" class="sm:w-44" />
          <USelect v-model="kind" :items="[{ value: 'any', label: 'Any kind' }, ...categories.map(c => ({ value: c.key, label: c.name }))]" aria-label="Kind" class="sm:w-40" />
          <USelect v-model="area" :items="[{ value: 'any', label: 'Any area' }, ...areaItems, { value: 'none', label: 'In no open area' }]" aria-label="Area" class="sm:w-52" />
          <UButton v-if="filtered" label="Clear" color="neutral" variant="ghost" @click="clear" />
        </div>
        <p v-if="!data.entries.length" class="rounded-lg border border-dashed border-default p-6 text-sm text-muted">Nothing here yet. What a scout finds comes in by itself. Add what you have heard of yourself.</p>
        <p v-else-if="!shown.length" class="rounded-lg border border-dashed border-default p-6 text-sm text-muted">Nothing here matches. If you know of one, add it: it will say what it still needs.</p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default" aria-label="Experiences">
          <li v-for="e in shown.slice(0, most)" :key="e.id" class="grid gap-2 p-3 md:grid-cols-[minmax(0,3fr)_minmax(9rem,auto)_minmax(0,2fr)] md:items-center md:gap-4">
            <div class="min-w-0"><NuxtLink :to="`${base}/${e.id}`" class="break-words font-medium text-highlighted hover:underline">{{ e.name }}</NuxtLink><span class="block text-sm text-muted">{{ [kindName(e.category), e.area, `${ATLAS_SOURCES[e.source]}${e.reports > 1 ? ` and ${e.reports - 1} more` : ''}`].filter(Boolean).join(' · ') }}</span><span v-if="wantedOf(e)" class="block text-sm" :class="wantedOf(e)!.wanted ? 'font-medium text-highlighted' : 'text-muted'">{{ wantedOf(e)!.asked }} asked to be told in {{ asked.days }} days{{ wantedOf(e)!.wanted ? ', so scouts see it first' : '' }}</span></div>
            <AtlasStageBadge :stage="e.stage" :off="e.off" />
            <p class="text-sm text-muted">{{ e.next }}</p>
          </li>
        </ul>
        <UButton v-if="shown.length > most" :label="`Show ${Math.min(PAGE, shown.length - most)} more`" color="neutral" variant="outline" @click="most += PAGE" />
      </section>

      <UCard v-if="data.unlisted.length">
        <template #header><h2 class="font-semibold text-highlighted">On sale, and not in the atlas</h2><p class="text-sm text-muted">Say what each is, and the grid counts it.</p></template>
        <ul class="divide-y divide-default">
          <li v-for="p in data.unlisted" :key="p.id" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <p class="min-w-0 break-words font-medium text-highlighted">{{ p.name }}</p>
            <div class="flex gap-2"><USelect v-model="unlistedKind[p.id]" :items="kinds" placeholder="What it is" :aria-label="`What ${p.name} is`" class="w-40" /><UButton label="Add" size="sm" :disabled="!unlistedKind[p.id]" :loading="busy === `sale-${p.id}`" :aria-label="`Add ${p.name}`" @click="list1(p)" /></div>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Kinds</h2><p class="text-sm text-muted">What a scout can choose from, and the rows above. Retiring one keeps what is in it.</p></template>
        <ul class="divide-y divide-default">
          <li v-for="c in categories" :key="c.key" class="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0">
            <form v-if="naming?.key === c.key" class="flex grow flex-wrap gap-2" @submit.prevent="rename"><UInput v-model="naming.name" :maxlength="ATLAS_TEXT.category" :aria-label="`New name for ${c.name}`" autofocus /><UButton type="submit" label="Save" size="sm" :loading="busy === `kind-${c.key}`" /><UButton label="Cancel" size="sm" color="neutral" variant="ghost" @click="naming = null" /></form>
            <template v-else>
              <span :class="c.retired ? 'text-muted' : 'text-highlighted'">{{ c.name }} <UBadge v-if="c.retired" label="Retired" color="neutral" variant="subtle" size="sm" /></span>
              <span class="flex gap-2"><UButton label="Rename" size="xs" color="neutral" variant="ghost" :aria-label="`Rename ${c.name}`" @click="naming = { key: c.key, name: c.name }" /><UButton :label="c.retired ? 'Bring back' : 'Retire'" size="xs" color="neutral" variant="ghost" :loading="busy === `kind-${c.key}`" :aria-label="`${c.retired ? 'Bring back' : 'Retire'} ${c.name}`" @click="changeKind(c.key, { retired: !c.retired })" /></span>
            </template>
          </li>
        </ul>
        <form class="mt-3 flex flex-wrap gap-2" @submit.prevent="addKind"><UInput v-model="newKind" :maxlength="ATLAS_TEXT.category" placeholder="Wellness" aria-label="A new kind" /><UButton type="submit" label="Add a kind" color="neutral" variant="outline" :disabled="newKind.trim().length < 2" :loading="busy === 'kind'" /></form>
      </UCard>

      <AdminRuleSettings group="guide" @saved="readAsked" />
      <AdminRuleSettings group="atlas" @saved="refresh" />
    </template>

    <UModal v-model:open="adding" title="Add an experience" description="A name and what it is are enough. It is only heard of until it has a pin and somebody to ask.">
      <template #body>
        <form id="add-entry" class="space-y-4" @submit.prevent="add">
          <UFormField label="Name"><UInput v-model="form.name" :maxlength="ATLAS_TEXT.name" class="w-full" /></UFormField>
          <UFormField label="What it is"><USelect v-model="form.category" :items="kinds" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="Where we heard of it"><UInput v-model="form.sourceNote" :maxlength="ATLAS_TEXT.sourceNote" placeholder="A driver at Atimpoku, a link, a flyer" class="w-full" /></UFormField>
          <UFormField label="Pin" help="In Google Maps, right-click the place and click the two numbers to copy them."><UInput v-model="form.pin" placeholder="6.20361, 0.08912" class="w-full" /></UFormField>
          <UFormField v-if="!form.pin.trim()" label="Or roughly where"><USelect v-model="form.areaId" :items="[{ value: 'none', label: 'Not known' }, ...areaItems]" class="w-full" /></UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Who to ask for"><UInput v-model="form.contactName" :maxlength="ATLAS_TEXT.contactName" autocomplete="off" class="w-full" /></UFormField>
            <UFormField label="Their phone"><UInput v-model="form.contactPhone" type="tel" autocomplete="off" placeholder="024 123 4567" class="w-full" /></UFormField>
          </div>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
        </form>
      </template>
      <template #footer><UButton type="submit" form="add-entry" label="Add" :loading="busy === 'add'" /><UButton label="Cancel" color="neutral" variant="ghost" @click="adding = false" /></template>
    </UModal>

    <UModal v-model:open="exporting" title="Download the atlas" :description="`${shown.length} ${shown.length === 1 ? 'entry' : 'entries'} with contacts, rates and test notes. It is written down that you took it, and why.`">
      <template #body><form id="export-atlas" @submit.prevent="download"><UFormField label="Why"><UInput v-model="reason" :maxlength="300" placeholder="For the scouts' briefing on Friday" class="w-full" /></UFormField></form></template>
      <template #footer><UButton type="submit" form="export-atlas" label="Download" :loading="busy === 'export'" :disabled="reason.trim().length < 3" /><UButton label="Cancel" color="neutral" variant="ghost" @click="exporting = false" /></template>
    </UModal>
  </div>
</template>
