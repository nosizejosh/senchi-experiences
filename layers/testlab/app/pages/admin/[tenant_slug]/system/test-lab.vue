<script setup lang="ts">
/**
 * System → Test Lab (D64, #279): add paid testers, keep their status and
 * agreement date, load each test plan's tests from CSV, make rounds and
 * watch coverage (#282), review reports (#281) and take the payout list (#282). Sys-admins only (server
 * middleware refuses everyone else, D27).
 */
import { parsePlanCsv } from '../../../../../shared/utils/testPlanCsv'

interface Tester {
  id: string, name: string, email: string, status: 'active' | 'paused' | 'ended', twoFactor: boolean | null
  devices: Array<{ kind: string, model: string }>, momoName: string | null, momoNumber: string | null, momoNetwork: string | null
  agreementSignedOn: string | null, notes: string | null
}
interface Plan { id: string, name: string, docUrl: string | null, tests: number, sections: Array<{ section: string, tests: number, minutes: number }> }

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

/* Plans */
const load = reactive({ name: 'Senchi test plan: ', docUrl: '', csv: '' })
const preview = computed(() => load.csv.trim() ? parsePlanCsv(load.csv) : null)
const loading = ref(false)
const loadResult = ref<{ added: number, updated: number, unchanged: number, retired: number } | null>(null)
function pickPlan(p: Plan) {
  load.name = p.name
  load.docUrl = p.docUrl ?? ''
  loadResult.value = null
}
async function loadPlan() {
  loading.value = true
  loadResult.value = null
  try {
    loadResult.value = await $fetch('/api/admin/lab/plans', { method: 'POST', body: { name: load.name.trim(), docUrl: load.docUrl.trim() || null, csv: load.csv } })
    load.csv = ''
    await refreshPlans()
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not load the plan'), color: 'error' })
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="p-4 sm:p-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold text-highlighted">Test Lab</h1>
      <p class="text-sm text-muted max-w-3xl">
        Paid remote testers run the Senchi test plans on their own phones and networks (D64). Add testers here and load each plan's tests.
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
        <div v-else class="overflow-x-auto">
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

    <div v-else-if="tab === 'plans'" class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <UCard>
        <template #header>
          <h2 class="font-semibold">Load a plan's tests</h2>
          <p class="text-sm text-muted">One line per test: <code>section,number,title,minutes,access</code>. Minutes default to 5; access is guest, backoffice or sysadmin (sysadmin tests stay with Josh). Loading again updates tests by number and retires any no longer listed.</p>
        </template>
        <div class="space-y-3">
          <UFormField label="Plan name"><UInput v-model="load.name" class="w-full" /></UFormField>
          <UFormField label="Claude Doc link"><UInput v-model="load.docUrl" placeholder="https://claude.ai/artifact/…" class="w-full" /></UFormField>
          <UFormField label="Tests (CSV)"><UTextarea v-model="load.csv" :rows="10" class="w-full font-mono" placeholder="A,A1,Open the planner for a lake day-out,5,guest" /></UFormField>
          <div v-if="preview" class="text-sm">
            <p v-if="!preview.errors.length" class="text-muted">{{ preview.cases.length }} tests in {{ new Set(preview.cases.map(c => c.section)).size }} sections, {{ preview.cases.reduce((n, c) => n + c.minutes, 0) }} minutes.</p>
            <ul v-else class="list-disc pl-5 text-error"><li v-for="e in preview.errors.slice(0, 8)" :key="e">{{ e }}</li></ul>
          </div>
          <UButton label="Load tests" icon="i-lucide-upload" :loading="loading" :disabled="!preview || !!preview.errors.length || load.name.trim().length < 3" @click="loadPlan" />
          <UAlert
v-if="loadResult" color="success" variant="soft" icon="i-lucide-check"
            :title="`${loadResult.added} added, ${loadResult.updated} updated, ${loadResult.unchanged} unchanged, ${loadResult.retired} retired`" />
        </div>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold">Plans</h2></template>
        <p v-if="!plans.length" class="text-sm text-muted">No plans loaded yet.</p>
        <ul v-else class="space-y-4">
          <li v-for="p in plans" :key="p.id">
            <div class="flex items-center justify-between gap-2">
              <a v-if="p.docUrl" :href="p.docUrl" target="_blank" rel="noopener" class="font-medium hover:underline">{{ p.name }}</a>
              <span v-else class="font-medium">{{ p.name }}</span>
              <UButton size="sm" variant="ghost" label="Load again" @click="pickPlan(p)" />
            </div>
            <p class="text-sm text-muted">{{ p.tests }} tests: {{ p.sections.map(s => `${s.section} ${s.tests}`).join(' · ') }}</p>
          </li>
        </ul>
      </UCard>
    </div>

    <TestlabRoundsPanel v-else-if="tab === 'rounds'" />
    <TestlabReviewPanel v-else-if="tab === 'review'" />
    <TestlabPayPanel v-else-if="tab === 'pay'" />
  </div>
</template>
