<script setup lang="ts">
/**
 * System → Test Lab → Rounds (#282, D64): make a round for a release or pull
 * request, give testers sections of a plan on one phone and network each,
 * watch each tester's load and the coverage grid fill, then close it.
 */
import { LAB_CELLS, canCover } from '../../../shared/utils/labMatrix'

interface RoundRow { id: string, name: string, kind: string, source: string | null, dueOn: string, status: 'open' | 'closed', assignments: number, pending: number, accepted: number }
interface Tester { id: string, name: string, status: string, devices: Array<{ kind: string, model: string, browsers?: string[] }>, twoFactor: boolean | null, agreementSignedOn: string | null }
interface Plan { id: string, name: string, sections: Array<{ section: string, tests: number }> }
interface Detail {
  round: { id: string, name: string, kind: string, source: string | null, dueOn: string, status: 'open' | 'closed' }
  assignments: Array<{ id: string, testerName: string, planName: string, section: string, cellLabel: string, tests: number, minutes: number, sent: number, accepted: number, pending: number }>
  load: Array<{ testerId: string, testerName: string, minutes: number, limitMinutes: number }>
  coverage: Array<{ planId: string, planName: string, sections: Array<{ section: string, cells: Record<string, { needed: number, accepted: number, assigned: boolean } | null> }> }>
  cells: Array<{ key: string, label: string }>
}

const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback
const { data: rounds, refresh: refreshRounds } = await useFetch<RoundRow[]>('/api/admin/lab/rounds', { default: () => [] })
const { data: testers } = await useFetch<Tester[]>('/api/admin/lab/testers', { default: () => [] })
const { data: plans } = await useFetch<Plan[]>('/api/admin/lab/plans', { default: () => [] })

/* New round */
const inAWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
const add = reactive({ name: '', kind: 'full', source: '', dueOn: inAWeek })
const KINDS = [{ label: 'Full: every section', value: 'full' }, { label: 'Regression: new and changed sections', value: 'regression' }, { label: 'Spot checks', value: 'spot' }]
const creating = ref(false)
async function create() {
  creating.value = true
  try {
    const { id } = await $fetch<{ id: string }>('/api/admin/lab/rounds', { method: 'POST', body: { name: add.name, kind: add.kind, source: add.source || null, dueOn: add.dueOn } })
    add.name = ''
    add.source = ''
    await refreshRounds()
    openId.value = id
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not make the round'), color: 'error' })
  }
  finally {
    creating.value = false
  }
}

/* One round */
const openId = ref('')
const { data: detail, refresh: refreshDetail } = await useFetch<Detail>(() => `/api/admin/lab/rounds/${openId.value}`, { immediate: false, watch: false })
watch(openId, (id) => { if (id) refreshDetail() })

const assign = reactive({ testerId: '', planId: '', cell: '', sections: [] as string[] })
const activeTesters = computed(() => testers.value.filter(t => t.status === 'active').map(t => ({ label: `${t.name}${t.twoFactor && t.agreementSignedOn ? '' : ' (not ready)'}`, value: t.id })))
const chosenTester = computed(() => testers.value.find(t => t.id === assign.testerId))
const cellItems = computed(() => LAB_CELLS.filter(c => chosenTester.value && canCover(c, chosenTester.value.devices)).map(c => ({ label: c.label, value: c.key })))
const planItems = computed(() => plans.value.map(p => ({ label: p.name, value: p.id })))
const sectionItems = computed(() => (plans.value.find(p => p.id === assign.planId)?.sections ?? []).map(s => ({ label: `${s.section} (${s.tests})`, value: s.section })))
watch(() => assign.testerId, () => { assign.cell = cellItems.value[0]?.value ?? '' })
watch(() => assign.planId, () => { assign.sections = [] })
const assigning = ref(false)
async function doAssign() {
  assigning.value = true
  try {
    const res = await $fetch<{ made: number, skipped: number }>(`/api/admin/lab/rounds/${openId.value}/assignments`, { method: 'POST', body: { ...assign } })
    toast.add({ title: `${res.made} assigned${res.skipped ? `, ${res.skipped} already had` : ''}`, color: 'success' })
    assign.sections = []
    await Promise.all([refreshDetail(), refreshRounds()])
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not assign'), color: 'error' })
  }
  finally {
    assigning.value = false
  }
}
async function unassign(id: string) {
  try {
    await $fetch(`/api/admin/lab/assignments/${id}`, { method: 'DELETE' })
    await Promise.all([refreshDetail(), refreshRounds()])
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not remove it'), color: 'error' })
  }
}
async function setStatus(status: 'open' | 'closed') {
  try {
    await $fetch(`/api/admin/lab/rounds/${openId.value}`, { method: 'PATCH', body: { status } })
    await Promise.all([refreshDetail(), refreshRounds()])
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not change the round'), color: 'error' })
  }
}
const hm = (m: number) => `${Math.floor(m / 60)} h ${m % 60} min`
const cellClass = (c: { needed: number, accepted: number, assigned: boolean } | null) =>
  !c ? 'text-dimmed' : c.accepted >= c.needed ? 'bg-success/15 text-success' : c.accepted > 0 ? 'bg-warning/15 text-warning' : c.assigned ? 'bg-elevated' : 'bg-error/10 text-error'
const dueLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
    <div class="space-y-6">
      <UCard>
        <template #header><h2 class="font-semibold">New round</h2></template>
        <form class="space-y-3" @submit.prevent="create">
          <UFormField label="Name"><UInput v-model="add.name" placeholder="Release 0.2.0 full round" required class="w-full" /></UFormField>
          <UFormField label="Kind"><USelect v-model="add.kind" :items="KINDS" class="w-full" /></UFormField>
          <UFormField label="What it tests" hint="optional"><UInput v-model="add.source" placeholder="release 0.2.0, or PR #295" class="w-full" /></UFormField>
          <UFormField label="Due"><UInput v-model="add.dueOn" type="date" class="w-full" /></UFormField>
          <UButton type="submit" label="Make the round" icon="i-lucide-plus" :loading="creating" :disabled="add.name.trim().length < 3" />
        </form>
      </UCard>
      <UCard>
        <template #header><h2 class="font-semibold">Rounds</h2></template>
        <p v-if="!rounds.length" class="text-sm text-muted">No rounds yet.</p>
        <ul class="space-y-1">
          <li v-for="r in rounds" :key="r.id">
            <button type="button" class="w-full rounded-md p-2 text-left hover:bg-elevated" :class="openId === r.id ? 'bg-elevated' : ''" @click="openId = r.id">
              <span class="font-medium">{{ r.name }}</span>
              <UBadge v-if="r.status === 'closed'" label="closed" color="neutral" variant="subtle" class="ml-1" />
              <span class="block text-xs text-muted">Due {{ dueLabel(r.dueOn) }} · {{ r.assignments }} assignments · {{ r.pending }} waiting · {{ r.accepted }} accepted</span>
            </button>
          </li>
        </ul>
      </UCard>
    </div>

    <div v-if="detail && openId" class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-lg font-semibold">{{ detail.round.name }}</h2>
          <p class="text-sm text-muted">{{ detail.round.kind }} · due {{ dueLabel(detail.round.dueOn) }}<span v-if="detail.round.source"> · {{ detail.round.source }}</span></p>
        </div>
        <UButton v-if="detail.round.status === 'open'" label="Close the round" icon="i-lucide-lock" variant="outline" color="neutral" @click="setStatus('closed')" />
        <UButton v-else label="Reopen" icon="i-lucide-lock-open" variant="outline" @click="setStatus('open')" />
      </div>

      <UCard v-if="detail.round.status === 'open'">
        <template #header><h3 class="font-semibold">Give a tester sections</h3><p class="text-sm text-muted">One phone and network at a time. Only the phones a tester has listed are offered.</p></template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Tester"><USelect v-model="assign.testerId" :items="activeTesters" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="Phone and network"><USelect v-model="assign.cell" :items="cellItems" :placeholder="assign.testerId ? 'They have none listed' : 'Choose a tester first'" class="w-full" /></UFormField>
          <UFormField label="Plan"><USelect v-model="assign.planId" :items="planItems" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="Sections"><USelect v-model="assign.sections" :items="sectionItems" multiple placeholder="Choose" class="w-full" /></UFormField>
        </div>
        <UButton class="mt-3" label="Assign" icon="i-lucide-user-check" :loading="assigning" :disabled="!assign.testerId || !assign.cell || !assign.planId || !assign.sections.length" @click="doAssign" />
      </UCard>

      <UCard v-if="detail.load.length">
        <template #header><h3 class="font-semibold">Each tester's load</h3></template>
        <ul class="text-sm space-y-1">
          <li v-for="l in detail.load" :key="l.testerId" :class="l.minutes > l.limitMinutes ? 'text-error' : ''">
            {{ l.testerName }}: {{ hm(l.minutes) }} of {{ hm(l.limitMinutes) }} a month<span v-if="l.minutes > l.limitMinutes"> (over)</span>
          </li>
        </ul>
      </UCard>

      <UCard v-for="p in detail.coverage" :key="p.planId">
        <template #header>
          <h3 class="font-semibold">Coverage: {{ p.planName }}</h3>
          <p class="text-sm text-muted">Tests accepted on each phone and network, out of those it needs. Red: needed and nobody assigned.</p>
        </template>
        <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm">
            <thead><tr class="text-left text-muted"><th class="py-1 pr-2">Section</th><th v-for="c in detail.cells" :key="c.key" class="px-1 font-normal">{{ c.label }}</th></tr></thead>
            <tbody>
              <tr v-for="s in p.sections" :key="s.section" class="border-t border-default">
                <td class="py-1 pr-2 font-mono">{{ s.section }}</td>
                <td v-for="c in detail.cells" :key="c.key" class="px-1 py-1">
                  <span class="block rounded px-2 py-1 text-center" :class="cellClass(s.cells[c.key] ?? null)">{{ s.cells[c.key] ? `${s.cells[c.key]!.accepted}/${s.cells[c.key]!.needed}` : '·' }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard>
        <template #header><h3 class="font-semibold">Assignments</h3></template>
        <p v-if="!detail.assignments.length" class="text-sm text-muted">Nobody yet.</p>
        <div v-else class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm">
            <thead class="text-left text-muted"><tr><th class="py-1 pr-3">Tester</th><th class="pr-3">Plan and section</th><th class="pr-3">Phone and network</th><th class="pr-3">Tests</th><th class="pr-3">Sent</th><th class="pr-3">Accepted</th><th /></tr></thead>
            <tbody>
              <tr v-for="a in detail.assignments" :key="a.id" class="border-t border-default">
                <td class="py-1 pr-3">{{ a.testerName }}</td>
                <td class="pr-3">{{ a.planName }}, {{ a.section }}</td>
                <td class="pr-3">{{ a.cellLabel }}</td>
                <td class="pr-3">{{ a.tests }} ({{ a.minutes }} min)</td>
                <td class="pr-3">{{ a.sent }}</td>
                <td class="pr-3">{{ a.accepted }}</td>
                <td><UButton v-if="!a.sent" size="xs" variant="ghost" color="neutral" icon="i-lucide-trash-2" aria-label="Remove" @click="unassign(a.id)" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </div>
    <p v-else class="text-sm text-muted">Choose a round, or make one.</p>
  </div>
</template>
