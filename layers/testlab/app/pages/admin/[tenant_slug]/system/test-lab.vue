<script setup lang="ts">
/**
 * System → Test Lab (D64, #279): add paid testers, keep their status and
 * agreement date, read the whole master test plan (docs/test-plans, loaded
 * from the deployed files, #484, D156), make rounds and watch coverage
 * (#282), review reports (#281) and take the payout list (#282). Sys-admins
 * only (server middleware refuses everyone else, D27).
 */

interface Tester {
  id: string, name: string, email: string, status: 'active' | 'paused' | 'ended', twoFactor: boolean | null
  devices: Array<{ kind: string, model: string }>, momoName: string | null, momoNumber: string | null, momoNetwork: string | null
  agreementSignedOn: string | null, notes: string | null
}
interface Plan { id: string, name: string, area: string | null, tests: number, sections: Array<{ section: string, tests: number, minutes: number }> }
interface PlanTestView { number: string, title: string, minutes: number, access: string, retired: boolean, stepsHtml: string, expectedHtml: string, text: string }
interface PlanArea { area: string, file: string, name: string, errors: string[], introHtml: string, tests: number, minutes: number, sections: Array<{ letter: string, name: string, introHtml: string, tests: PlanTestView[] }> }
interface PlanChange { version: string, date: string | null, items: Array<{ area: string, sections: Array<{ letter: string, isNew: boolean }> }> }
interface PlanFiles { hash: string, loaded: boolean, changes: { unreleased: PlanChange | null, latest: PlanChange | null }, areas: PlanArea[] }

useHead({ title: 'Test Lab' })
const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback
const route = useRoute()
const tab = ref((route.query.tab as string | undefined) ?? 'testers')
const tabs = [
  { label: 'Testers', value: 'testers', icon: 'i-lucide-users' },
  { label: 'Test plans', value: 'plans', icon: 'i-lucide-list-checks' },
  { label: 'Rounds', value: 'rounds', icon: 'i-lucide-calendar-check' },
  { label: 'Review', value: 'review', icon: 'i-lucide-inbox' },
  { label: 'Pay', value: 'pay', icon: 'i-lucide-wallet' }
]
const { data: testers, refresh: refreshTesters } = await useFetch<Tester[]>('/api/admin/lab/testers', { default: () => [] })
const { data: plans, refresh: refreshPlans } = await useFetch<Plan[]>('/api/admin/lab/plans', { default: () => [] })

/* Testers */
const add = reactive({ name: '', email: '' })
const adding = ref(false)
const lastAdded = ref<{ name: string, email: string, existing: boolean } | null>(null)
const origin = useRequestURL().origin
async function addTester() {
  adding.value = true
  try {
    const res = await $fetch<{ existingAccount: boolean }>('/api/admin/lab/testers', { method: 'POST', body: { name: add.name, email: add.email } })
    lastAdded.value = { name: add.name, email: add.email, existing: res.existingAccount }
    add.name = ''
    add.email = ''
    await refreshTesters()
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not add the tester'), color: 'error' })
  }
  finally {
    adding.value = false
  }
}

const STATUS = [{ label: 'Active', value: 'active' }, { label: 'Paused', value: 'paused' }, { label: 'Ended', value: 'ended' }]
const NETWORKS = [{ label: 'MTN', value: 'mtn' }, { label: 'Telecel', value: 'telecel' }, { label: 'AirtelTigo', value: 'airteltigo' }]
const editing = ref<string | null>(null)
const edit = reactive({ status: 'active', agreementSignedOn: '', notes: '', momoName: '', momoNumber: '', momoNetwork: 'mtn' })
function startEdit(t: Tester) {
  editing.value = t.id
  Object.assign(edit, { status: t.status, agreementSignedOn: t.agreementSignedOn ?? '', notes: t.notes ?? '', momoName: t.momoName ?? '', momoNumber: t.momoNumber ?? '', momoNetwork: t.momoNetwork ?? 'mtn' })
}
const savingEdit = ref(false)
async function saveEdit(id: string) {
  savingEdit.value = true
  try {
    await $fetch(`/api/admin/lab/testers/${id}`, {
      method: 'PATCH',
      body: {
        status: edit.status,
        agreementSignedOn: edit.agreementSignedOn || null,
        notes: edit.notes.trim() || null,
        momoName: edit.momoName.trim() || null,
        momoNumber: edit.momoNumber.trim() || null,
        momoNetwork: edit.momoNumber.trim() ? edit.momoNetwork : null
      }
    })
    editing.value = null
    await refreshTesters()
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not save'), color: 'error' })
  }
  finally {
    savingEdit.value = false
  }
}
const ready = (t: Tester) => t.status === 'active' && !!t.twoFactor && !!t.agreementSignedOn && t.devices.length > 0 && !!t.momoNumber

/* The master test plan (#484, D156): read from the deployed files */
const { data: planFiles, execute: loadPlanFiles, status: planFilesStatus } = useFetch<PlanFiles>('/api/admin/lab/plan-files', { immediate: false, server: false })
watch(tab, (t) => { if (t === 'plans' && !planFiles.value) void loadPlanFiles() }, { immediate: true })
const areaKey = ref((route.query.area as string | undefined) ?? '')
const query = ref('')
const showRetired = ref(false)
const areaItems = computed(() => (planFiles.value?.areas ?? []).map(a => ({ label: `${a.name.replace(/^Senchi test plan: /, '')} (${a.tests})`, value: a.area })))
watch(planFiles, (p) => { if (p && !p.areas.some(a => a.area === areaKey.value)) areaKey.value = p.areas[0]?.area ?? '' })
const currentArea = computed(() => planFiles.value?.areas.find(a => a.area === areaKey.value) ?? null)
const areaName = (area: string) => planFiles.value?.areas.find(a => a.area === area)?.name.replace(/^Senchi test plan: /, '') ?? area
/** A section's change, on the test site now or in the latest release (D93) */
function sectionChange(area: string, letter: string) {
  const c = planFiles.value?.changes
  const now = c?.unreleased?.items.find(i => i.area === area)?.sections.find(s => s.letter === letter)
  if (now) return { label: now.isNew ? 'New, not released' : 'Changed, not released', color: 'warning' as const }
  const rel = c?.latest?.items.find(i => i.area === area)?.sections.find(s => s.letter === letter)
  if (rel) return { label: `${rel.isNew ? 'New' : 'Changed'} in ${c!.latest!.version}`, color: 'info' as const }
  return null
}
const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (q.length < 2) return null
  return (planFiles.value?.areas ?? []).map(a => ({
    area: a,
    tests: a.sections.flatMap(s => s.tests.filter(t => (showRetired.value || !t.retired) && (t.number.toLowerCase() === q || t.title.toLowerCase().includes(q) || t.text.toLowerCase().includes(q)))
      .map(t => ({ section: s, test: t })))
  })).filter(r => r.tests.length)
})
const resultCount = computed(() => results.value?.reduce((n, r) => n + r.tests.length, 0) ?? 0)
const syncing = ref(false)
async function syncPlans() {
  syncing.value = true
  try {
    const r = await $fetch<{ plans: number, added: number, updated: number, unchanged: number, retired: number, skipped: string[] }>('/api/admin/lab/plans/sync', { method: 'POST' })
    toast.add({ title: `${r.plans} plans loaded: ${r.added} added, ${r.updated} updated, ${r.unchanged} unchanged, ${r.retired} retired`, description: r.skipped.length ? `Skipped: ${r.skipped.join('; ')}` : undefined, color: r.skipped.length ? 'warning' : 'success' })
    await Promise.all([refreshPlans(), loadPlanFiles()])
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not load the plans'), color: 'error' })
  }
  finally {
    syncing.value = false
  }
}
const ACCESS_COLOR: Record<string, 'neutral' | 'primary' | 'warning'> = { guest: 'primary', backoffice: 'neutral', sysadmin: 'warning' }
</script>

<template>
  <div class="p-4 sm:p-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold text-highlighted">Test Lab</h1>
      <p class="text-sm text-muted max-w-3xl">
        Paid remote testers run the Senchi test plans on their own phones and networks (D64). Add testers here and read the master test plan.
        Make rounds and give testers sections, review their reports, and take the monthly payout list.
      </p>
    </div>

    <UTabs v-model="tab" :items="tabs" :content="false" class="w-full" />

    <div v-if="tab === 'testers'" class="space-y-6">
      <UCard>
        <template #header><h2 class="font-semibold">Add a tester</h2></template>
        <form class="flex flex-wrap items-end gap-3" @submit.prevent="addTester">
          <UFormField label="Name"><UInput v-model="add.name" required class="w-56" /></UFormField>
          <UFormField label="Email"><UInput v-model="add.email" type="email" required class="w-64" /></UFormField>
          <UButton type="submit" label="Add" icon="i-lucide-user-plus" :loading="adding" />
        </form>
        <UAlert
v-if="lastAdded" class="mt-4" color="success" variant="soft" icon="i-lucide-check"
          :title="`${lastAdded.name} is a tester`"
          :description="lastAdded.existing
            ? `They already had an account. Ask them to sign in at ${origin}/signin; they'll land on the Test Lab and set up two-step sign-in.`
            : `Send them this: open ${origin}/forgot-password, enter ${lastAdded.email}, set a password from the email, sign in, and turn on two-step sign-in. Then record their signed agreement below.`" />
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold">Testers</h2></template>
        <p v-if="!testers.length" class="text-sm text-muted">No testers yet.</p>
        <div v-else class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm">
            <thead class="text-left text-muted">
              <tr><th class="py-2 pr-3">Name</th><th class="pr-3">Status</th><th class="pr-3">Two-step</th><th class="pr-3">Agreement</th><th class="pr-3">Devices</th><th class="pr-3">MoMo</th><th class="pr-3">Ready</th><th /></tr>
            </thead>
            <tbody>
              <template v-for="t in testers" :key="t.id">
                <tr class="border-t border-default">
                  <td class="py-2 pr-3"><div class="font-medium">{{ t.name }}</div><div class="text-muted">{{ t.email }}</div></td>
                  <td class="pr-3"><UBadge :label="t.status" :color="t.status === 'active' ? 'success' : 'neutral'" variant="subtle" /></td>
                  <td class="pr-3">{{ t.twoFactor ? 'On' : 'Not yet' }}</td>
                  <td class="pr-3">{{ t.agreementSignedOn ?? 'Not signed' }}</td>
                  <td class="pr-3">{{ t.devices.map(d => d.model).join(', ') || 'None' }}</td>
                  <td class="pr-3">{{ t.momoNumber ? `${t.momoNetwork?.toUpperCase()} …${t.momoNumber.slice(-3)}` : 'None' }}</td>
                  <td class="pr-3">{{ ready(t) ? 'Yes' : 'No' }}</td>
                  <td><UButton size="sm" variant="ghost" icon="i-lucide-pencil" label="Edit" @click="startEdit(t)" /></td>
                </tr>
                <tr v-if="editing === t.id">
                  <td colspan="8" class="pb-4">
                    <div class="grid gap-3 sm:grid-cols-3 rounded-md border border-default p-3">
                      <UFormField label="Status"><USelect v-model="edit.status" :items="STATUS" class="w-full" /></UFormField>
                      <UFormField label="Agreement signed on"><UInput v-model="edit.agreementSignedOn" type="date" class="w-full" /></UFormField>
                      <UFormField label="MoMo network"><USelect v-model="edit.momoNetwork" :items="NETWORKS" class="w-full" /></UFormField>
                      <UFormField label="MoMo name"><UInput v-model="edit.momoName" class="w-full" /></UFormField>
                      <UFormField label="MoMo number"><UInput v-model="edit.momoNumber" class="w-full" /></UFormField>
                      <UFormField label="Notes" class="sm:col-span-3"><UTextarea v-model="edit.notes" :rows="2" class="w-full" /></UFormField>
                      <div class="flex gap-2 sm:col-span-3">
                        <UButton label="Save" :loading="savingEdit" @click="saveEdit(t.id)" />
                        <UButton label="Cancel" variant="ghost" color="neutral" @click="editing = null" />
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
          <p class="mt-3 text-xs text-muted">Ready means active, two-step sign-in on, agreement signed, at least one device and a MoMo number. Testers add their own devices and MoMo details at /lab.</p>
        </div>
      </UCard>
    </div>

    <div v-else-if="tab === 'plans'" class="space-y-6">
      <UCard>
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 class="font-semibold">The master test plan</h2>
              <p class="text-sm text-muted max-w-3xl">
                Every plan is a file in the repository, <code>docs/test-plans/&lt;area&gt;.md</code>, and loads from the deployed files when the server starts (D156): nothing is pasted.
                A pull request that gives people something to try adds or changes its tests there. A test that leaves the plan is retired, never deleted, so its reports stay.
              </p>
            </div>
            <UButton label="Load again from files" icon="i-lucide-refresh-cw" variant="outline" :loading="syncing" @click="syncPlans" />
          </div>
        </template>
        <p v-if="planFilesStatus === 'pending' && !planFiles" class="text-sm text-muted">Loading the plans…</p>
        <div v-else-if="planFiles" class="grid gap-4 md:grid-cols-2 text-sm">
          <div v-for="c in [planFiles.changes.unreleased, planFiles.changes.latest]" :key="c?.version ?? 'none'">
            <template v-if="c">
              <h3 class="font-medium">{{ c.version === 'Unreleased' ? 'On the test site now, not released yet' : `In release ${c.version}${c.date ? ` (${c.date})` : ''}` }}</h3>
              <p v-if="!c.items.length" class="text-muted">No test-plan sections named under Retest.</p>
              <ul v-else class="mt-1 space-y-1">
                <li v-for="i in c.items" :key="i.area">
                  <button type="button" class="font-medium hover:underline" @click="areaKey = i.area; query = ''">{{ areaName(i.area) }}</button>:
                  {{ i.sections.map(x => x.isNew ? `${x.letter} (new)` : x.letter).join(', ') }}
                </li>
              </ul>
            </template>
          </div>
        </div>
      </UCard>

      <div v-if="planFiles" class="space-y-4">
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Search every plan" class="grow">
            <UInput v-model="query" icon="i-lucide-search" placeholder="A test number, a word in its title, steps or expected result" class="w-full" />
          </UFormField>
          <UFormField v-if="!results" label="Plan"><USelect v-model="areaKey" :items="areaItems" class="w-72" /></UFormField>
          <USwitch v-model="showRetired" label="Show retired tests" />
        </div>

        <template v-if="results">
          <p class="text-sm text-muted">{{ resultCount }} {{ resultCount === 1 ? 'test' : 'tests' }} found</p>
          <UCard v-for="r in results" :key="r.area.area">
            <template #header><h3 class="font-semibold">{{ r.area.name }}</h3></template>
            <ul class="space-y-4">
              <li v-for="x in r.tests" :key="x.test.number">
                <p class="font-medium"><span class="font-mono">{{ x.test.number }}</span> {{ x.test.title }} <span class="text-muted text-sm">· section {{ x.section.letter }}: {{ x.section.name }}</span></p>
                <div class="mt-1 grid gap-3 text-sm md:grid-cols-2">
                  <div><p class="text-xs font-semibold uppercase text-muted">Steps</p><TestlabPlanText :html="x.test.stepsHtml" /></div>
                  <div><p class="text-xs font-semibold uppercase text-muted">Expected</p><TestlabPlanText :html="x.test.expectedHtml" /></div>
                </div>
              </li>
            </ul>
          </UCard>
        </template>

        <UCard v-else-if="currentArea">
          <template #header>
            <h3 class="font-semibold">{{ currentArea.name }}</h3>
            <p class="text-sm text-muted"><code>{{ currentArea.file }}</code> · {{ currentArea.tests }} tests · {{ Math.round(currentArea.minutes / 60) }} h</p>
          </template>
          <UAlert v-if="currentArea.errors.length" color="error" variant="soft" icon="i-lucide-triangle-alert" title="This file isn't loaded: fix it in the repository" :description="currentArea.errors.slice(0, 5).join(' · ')" class="mb-4" />
          <TestlabPlanText v-if="currentArea.introHtml" :html="currentArea.introHtml" class="mb-4 text-sm" />
          <section v-for="sec in currentArea.sections" :key="sec.letter" class="border-t border-default py-4">
            <div class="flex flex-wrap items-center gap-2">
              <h4 class="font-semibold text-highlighted">{{ sec.letter }}. {{ sec.name }}</h4>
              <UBadge v-if="sectionChange(currentArea.area, sec.letter)" :label="sectionChange(currentArea.area, sec.letter)!.label" :color="sectionChange(currentArea.area, sec.letter)!.color" variant="subtle" />
            </div>
            <TestlabPlanText v-if="sec.introHtml" :html="sec.introHtml" class="mt-2 text-sm" />
            <ul class="mt-2 divide-y divide-default rounded-md border border-default">
              <li v-for="t in sec.tests.filter(x => showRetired || !x.retired)" :key="t.number">
                <details class="group p-3">
                  <summary class="flex cursor-pointer flex-wrap items-baseline gap-2" :class="t.retired ? 'text-muted line-through' : ''">
                    <span class="font-mono font-medium">{{ t.number }}</span>
                    <span>{{ t.title }}</span>
                    <span v-if="!t.retired" class="text-xs text-muted">{{ t.minutes }} min</span>
                    <UBadge v-if="!t.retired" :label="t.access" :color="ACCESS_COLOR[t.access] ?? 'neutral'" variant="subtle" size="sm" />
                    <UBadge v-else label="retired" color="neutral" variant="subtle" size="sm" />
                  </summary>
                  <div class="mt-2 grid gap-3 text-sm md:grid-cols-2">
                    <div><p class="text-xs font-semibold uppercase text-muted">Steps</p><TestlabPlanText :html="t.stepsHtml" /></div>
                    <div v-if="t.expectedHtml"><p class="text-xs font-semibold uppercase text-muted">Expected</p><TestlabPlanText :html="t.expectedHtml" /></div>
                  </div>
                </details>
              </li>
            </ul>
          </section>
        </UCard>
      </div>

      <UCard>
        <template #header><h2 class="font-semibold">Loaded in the Test Lab</h2></template>
        <p v-if="!plans.length" class="text-sm text-muted">No plans loaded yet.</p>
        <ul v-else class="space-y-3 text-sm">
          <li v-for="p in plans" :key="p.id">
            <span class="font-medium">{{ p.name }}</span>
            <span class="text-muted"> · {{ p.area ? `docs/test-plans/${p.area}.md` : 'no file: loaded by CSV before D156, kept for its reports' }}</span>
            <p class="text-muted">{{ p.tests }} live tests: {{ p.sections.map(s => `${s.section} ${s.tests}`).join(' · ') }}</p>
          </li>
        </ul>
      </UCard>
    </div>

    <TestlabRoundsPanel v-else-if="tab === 'rounds'" />
    <TestlabReviewPanel v-else-if="tab === 'review'" />
    <TestlabPayPanel v-else-if="tab === 'pay'" />
  </div>
</template>
