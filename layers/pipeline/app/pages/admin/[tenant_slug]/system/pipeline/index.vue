<script setup lang="ts">
/**
 * System → Pipeline (#1095, D439): the companies, institutions, organisers
 * and sponsors 82Brands is winning, as a board by stage or a list by what is
 * due next. The filters are in the address, so a view can be kept or sent.
 * Sys-admins only (the server's System guard refuses everyone else, D27).
 * docs/manual/73-pipeline.md
 */
import { becomesCompany, hoursInWords, isOpenLead, LEAD_KIND_WORDS, LEAD_KINDS, LEAD_STAGE_WORDS, LEAD_STAGES, nextState, type LeadKind, type LeadStage, type PipelineMeasures } from '../../../../../../shared/utils/pipeline'
import { fetchProblem, staffCedis } from '../../../../../../../booking/shared/utils/staff'

interface Lead { id: string, kind: LeadKind, name: string, contactName: string | null, contactRole: string | null, stage: LeadStage, stageAt: string, valuePesewas: number | null, source: string | null, ownerId: string | null, ownerName: string | null, nextStep: string | null, nextOn: string | null, nextChangedAt: string, accountId: string | null }
interface Data { leads: Lead[], more: boolean, owners: Array<{ id: string, name: string }>, today: string, soonDays: number, closedDays: number, importRows: number, measures: PipelineMeasures }

const route = useRoute()
const toast = useToast()
const { data, error, refresh } = await useFetch<Data>('/api/admin/pipeline')
const base = computed(() => route.path.replace(/\/$/, ''))

// The view and the filters, in the address
const q = (k: string, fallback: string) => computed({
  get: () => typeof route.query[k] === 'string' ? route.query[k] as string : fallback,
  set: (v: string) => { void navigateTo({ query: { ...route.query, [k]: v === fallback ? undefined : v } }, { replace: true }) }
})
const view = q('view', 'board')
const stage = q('stage', 'any')
const owner = q('owner', 'any')
const kind = q('kind', 'any')
const next = q('next', 'any')
const filtered = computed(() => [stage, owner, kind, next].some(f => f.value !== 'any'))
const clear = () => navigateTo({ query: view.value === 'board' ? {} : { view: view.value } }, { replace: true })

const stages = [{ value: 'any', label: 'Any stage' }, { value: 'open', label: 'Still open' }, ...LEAD_STAGES.map(s => ({ value: s, label: LEAD_STAGE_WORDS[s] }))]
const kinds = [{ value: 'any', label: 'Any kind' }, ...LEAD_KINDS.map(k => ({ value: k, label: LEAD_KIND_WORDS[k] }))]
const nexts = computed(() => [{ value: 'any', label: 'Any next step' }, { value: 'late', label: 'Overdue' }, { value: 'soon', label: `Due in ${data.value?.soonDays ?? 7} days` }, { value: 'none', label: 'None with a day' }])
const owners = computed(() => {
  const named = new Map((data.value?.owners ?? []).map(o => [o.id, o.name]))
  for (const l of data.value?.leads ?? []) if (l.ownerId && !named.has(l.ownerId)) named.set(l.ownerId, l.ownerName ?? 'Someone')
  return [{ value: 'any', label: 'Any owner' }, { value: 'nobody', label: 'Nobody' }, ...[...named].map(([value, label]) => ({ value, label }))]
})
const leads = computed(() => (data.value?.leads ?? []).filter(l =>
  (stage.value === 'any' || (stage.value === 'open' ? isOpenLead(l.stage) : l.stage === stage.value))
  && (kind.value === 'any' || l.kind === kind.value)
  && (owner.value === 'any' || (owner.value === 'nobody' ? !l.ownerId : l.ownerId === owner.value))
  && (next.value === 'any' || nextState(l, data.value!.today, data.value!.soonDays) === next.value)))

/** The board drops a lead won or lost long ago; asked for by its stage, all of them are there */
const onBoard = (l: Lead) => isOpenLead(l.stage) || stage.value === l.stage || Date.parse(l.stageAt) >= Date.parse(`${data.value!.today}T00:00:00Z`) - data.value!.closedDays * 86_400_000
const columns = computed(() => LEAD_STAGES.filter(s => stage.value === 'any' || (stage.value === 'open' ? isOpenLead(s) : s === stage.value)).map((s) => {
  const mine = leads.value.filter(l => l.stage === s && onBoard(l))
  return { stage: s, leads: mine, value: mine.reduce((n, l) => n + (l.valuePesewas ?? 0), 0) }
}))

const m = computed(() => data.value?.measures)
const overdue = computed(() => (data.value?.leads ?? []).filter(l => nextState(l, data.value!.today, data.value!.soonDays) === 'late').length)

// Moving a lead: a company or an institution won is asked whether it becomes a Company
const moving = ref<string | null>(null)
const winning = ref<Lead | null>(null)
const winOpen = ref(false)
const hosts = ref<Array<{ slug: string, name: string }>>([])
async function move(l: Lead, to: LeadStage) {
  if (to === 'won' && becomesCompany(l.kind) && !l.accountId) {
    try {
      hosts.value = (await $fetch<{ hosts: Array<{ slug: string, name: string }> }>(`/api/admin/pipeline/${l.id}`)).hosts
      winning.value = l
      winOpen.value = true
    }
    catch (e) {
      toast.add({ title: 'Not moved', description: fetchProblem(e).message, color: 'error' })
    }
    return
  }
  await setStage(l, to)
}
async function setStage(l: Lead, to: LeadStage) {
  moving.value = l.id
  try {
    await $fetch(`/api/admin/pipeline/${l.id}`, { method: 'PATCH', body: { stage: to } })
    toast.add({ title: `${l.name}: ${LEAD_STAGE_WORDS[to]}`, color: 'success' })
  }
  catch (e) {
    toast.add({ title: 'Not moved', description: fetchProblem(e).message, color: 'error' })
  }
  await refresh()
  moving.value = null
}

// Adding one
const adding = ref(false)
const draft = ref(leadDraft())
const saving = ref(false)
const { user } = useAuth()
function startAdd() {
  const me = (user.value as { id?: string } | null)?.id
  draft.value = { ...leadDraft(), ownerId: data.value?.owners.some(o => o.id === me) ? me! : 'nobody' }
  adding.value = true
}
async function add() {
  const r = leadFromDraft(draft.value)
  if ('problem' in r) { toast.add({ title: 'Not added', description: r.problem, color: 'error' }); return }
  saving.value = true
  try {
    await $fetch('/api/admin/pipeline', { method: 'POST', body: r.body })
    adding.value = false
    toast.add({ title: `${draft.value.name.trim()} added`, color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not added', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    saving.value = false
  }
}
const sources = computed(() => [...new Set((data.value?.leads ?? []).map(l => l.source).filter((s): s is string => !!s))].sort())
const importing = ref(false)
</script>

<template>
  <div class="space-y-4 p-4 pb-16">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Pipeline</h1>
        <p class="max-w-3xl text-sm text-muted">Companies, institutions, organisers and sponsors you are winning, each with a next step and its day. Only 82Brands' sys-admins see them.</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton icon="i-lucide-upload" label="Import CSV" color="neutral" variant="outline" @click="importing = true" />
        <UButton icon="i-lucide-plus" label="Add a lead" @click="startAdd" />
      </div>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="Could not load the pipeline" :description="error.statusMessage || error.message" />
    <template v-else-if="data && m">
      <dl class="grid gap-3 sm:grid-cols-2">
        <div class="rounded-lg border border-default p-3">
          <dt class="text-sm text-muted">Open leads without a dated next step</dt>
          <dd class="text-highlighted"><span class="text-xl font-semibold tabular-nums">{{ m.nextStep.without }}</span> <span class="text-sm text-muted">{{ m.nextStep.without ? m.nextStep.oldestDays ? `· the longest for ${m.nextStep.oldestDays} ${m.nextStep.oldestDays === 1 ? 'day' : 'days'}` : '· the longest since today' : '· every one has its day' }}</span></dd>
        </div>
        <div class="rounded-lg border border-default p-3">
          <dt class="text-sm text-muted">Time from a request to its quote</dt>
          <dd class="text-highlighted"><span class="text-xl font-semibold tabular-nums">{{ m.quotes.middleHours != null ? hoursInWords(m.quotes.middleHours) : 'None yet' }}</span> <span class="text-sm text-muted">{{ [m.quotes.answered ? `the middle of ${m.quotes.answered} in ${m.quotes.days} days; the slowest ${hoursInWords(m.quotes.slowestHours!)}` : `no quote linked in ${m.quotes.days} days`, m.quotes.waiting ? `${m.quotes.waiting} waiting, the longest ${hoursInWords(m.quotes.longestWaitHours!)}` : ''].filter(Boolean).map(t => `· ${t}`).join(' ') }}</span></dd>
        </div>
      </dl>

      <div class="flex flex-wrap items-center gap-2">
        <div class="flex rounded-md border border-default p-0.5" role="group" aria-label="View">
          <UButton size="sm" icon="i-lucide-kanban" label="Board" :color="view === 'board' ? 'primary' : 'neutral'" :variant="view === 'board' ? 'soft' : 'ghost'" :aria-pressed="view === 'board'" @click="view = 'board'" />
          <UButton size="sm" icon="i-lucide-list" label="List" :color="view === 'list' ? 'primary' : 'neutral'" :variant="view === 'list' ? 'soft' : 'ghost'" :aria-pressed="view === 'list'" @click="view = 'list'" />
        </div>
        <div class="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
          <USelect v-model="stage" :items="stages" aria-label="Stage" class="sm:w-36" />
          <USelect v-model="owner" :items="owners" aria-label="Owner" class="sm:w-40" />
          <USelect v-model="next" :items="nexts" aria-label="Next step" class="sm:w-40" />
          <USelect v-model="kind" :items="kinds" aria-label="Kind" class="sm:w-36" />
        </div>
        <UButton v-if="overdue && next !== 'late'" size="sm" color="error" variant="soft" icon="i-lucide-alarm-clock" :label="`${overdue} overdue`" @click="next = 'late'" />
        <UButton v-if="filtered" size="sm" color="neutral" variant="ghost" label="Clear" @click="clear" />
      </div>
      <p v-if="data.more" class="text-sm text-warning">There are more leads than this page reads, so some aren't here: first the oldest won and lost ones, then those whose next step is furthest off.</p>

      <div v-if="!data.leads.length" class="rounded-lg border border-dashed border-default p-6 text-sm text-muted">Nobody here yet. Add a lead, or import the Growth Tracker's CSV.</div>
      <p v-else-if="!leads.length" class="rounded-lg border border-dashed border-default p-6 text-sm text-muted">No lead matches these filters.</p>

      <!-- By stage: columns side by side, a screen each on a phone -->
      <div v-else-if="view === 'board'" class="-mx-4 snap-x snap-mandatory overflow-x-auto px-4 pb-2 sm:snap-none" tabindex="0" role="region" aria-label="Board, scrolls sideways">
        <div class="flex gap-3">
          <section v-for="c in columns" :key="c.stage" class="w-[82vw] shrink-0 snap-center rounded-lg bg-elevated/50 p-2 sm:w-60" :aria-label="LEAD_STAGE_WORDS[c.stage]">
            <h2 class="flex items-baseline justify-between gap-2 px-1 pb-2 text-sm font-semibold text-highlighted">
              <span>{{ LEAD_STAGE_WORDS[c.stage] }} <span class="font-normal text-muted tabular-nums">{{ c.leads.length }}</span></span>
              <span v-if="c.value" class="font-normal text-muted tabular-nums">{{ staffCedis(c.value) }}</span>
            </h2>
            <ul class="space-y-2">
              <li v-for="l in c.leads" :key="l.id" class="space-y-2 rounded-md border border-default bg-default p-3">
                <div>
                  <NuxtLink :to="`${base}/${l.id}`" class="break-words font-medium text-highlighted hover:underline">{{ l.name }}</NuxtLink>
                  <span class="block text-sm text-muted">{{ [LEAD_KIND_WORDS[l.kind], l.valuePesewas != null ? staffCedis(l.valuePesewas) : null, l.ownerName ?? 'Nobody\'s'].filter(Boolean).join(' · ') }}</span>
                </div>
                <PipelineNext :lead="l" :today="data.today" :soon-days="data.soonDays" />
                <PipelineStage :stage="l.stage" :name="l.name" :busy="moving === l.id" @move="to => move(l, to)" />
              </li>
              <li v-if="!c.leads.length" class="px-1 py-3 text-sm text-muted">Nobody</li>
            </ul>
          </section>
        </div>
      </div>

      <!-- By what is due next -->
      <ul v-else class="divide-y divide-default rounded-lg border border-default" aria-label="Leads">
        <li v-for="l in leads" :key="l.id" class="grid gap-2 p-3 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_8rem_9rem] md:items-center md:gap-4">
          <div class="min-w-0">
            <NuxtLink :to="`${base}/${l.id}`" class="break-words font-medium text-highlighted hover:underline">{{ l.name }}</NuxtLink>
            <span class="block text-sm text-muted">{{ [LEAD_KIND_WORDS[l.kind], l.ownerName ?? 'Nobody\'s', l.source].filter(Boolean).join(' · ') }}</span>
          </div>
          <PipelineNext :lead="l" :today="data.today" :soon-days="data.soonDays" />
          <span class="text-sm tabular-nums md:text-right" :class="l.valuePesewas == null ? 'text-muted' : ''">{{ l.valuePesewas == null ? 'No value yet' : staffCedis(l.valuePesewas) }}</span>
          <PipelineStage :stage="l.stage" :name="l.name" :busy="moving === l.id" @move="to => move(l, to)" />
        </li>
      </ul>
    </template>

    <AdminRuleSettings group="pipeline" @saved="refresh" />
    <AdminRuleSettings group="sales-desk" />
    <SalesDeskLook />

    <UModal v-model:open="adding" title="Add a lead" description="Give it a next step and a day, so it is never forgotten.">
      <template #body>
        <form id="add-lead" @submit.prevent="add">
          <PipelineFields v-model="draft" :owners="data?.owners ?? []" :sources="sources" />
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="adding = false" />
          <UButton type="submit" form="add-lead" label="Add" :loading="saving" :disabled="draft.name.trim().length < 2" />
        </div>
      </template>
    </UModal>
    <PipelineImport v-model:open="importing" :max-rows="data?.importRows ?? 0" @added="refresh" />
    <PipelineWin v-if="winning" v-model:open="winOpen" :lead="winning" :hosts="hosts" @saved="refresh" @plain="setStage(winning, 'won')" />
  </div>
</template>
