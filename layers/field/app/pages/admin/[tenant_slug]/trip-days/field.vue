<script setup lang="ts">
/**
 * From the field (#1108, D495, D496): which scouts are out and who isn't back,
 * and what they reported, for whoever is on duty and sys-admins. Under Trip
 * days, whose guard refuses anyone else. docs/manual/82-trip-days.md
 */
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { useLastGood } from '../../../../../../tripdays/app/composables/useLastGood'
import { closeProblem, REPORT_LIMITS, weekWords, type DeskReport } from '../../../../../shared/utils/fieldReports'
import { timeWords, type DeskCheckIn } from '../../../../../shared/utils/checkIns'
import type { FieldDesk } from '../../../../../server/utils/fieldReports'

const route = useRoute()
const toast = useToast()
// Set before anything is awaited, or it would never run (#985)
const reload = ref<() => Promise<void>>()
useIntervalFn(() => { if (document.visibilityState === 'visible') void reload.value?.() }, 30_000)
const now = useNow({ interval: 20_000 })
const { data, error, refresh } = await useFetch<FieldDesk>('/api/trip-days/field')
reload.value = async () => { await refresh() }
const { shown: desk, stale } = useLastGood<FieldDesk>(data, error)
const open = computed(() => desk.value?.reports.filter(r => !r.closedAt) ?? [])
const closed = computed(() => (desk.value?.reports.filter(r => r.closedAt) ?? []).sort((a, b) => b.closedAt!.localeCompare(a.closedAt!)))
const week = computed(() => weekWords(desk.value?.week ?? {}))

const busy = ref<string | null>(null)
async function run(key: string, work: () => Promise<string>) {
  busy.value = key
  try {
    toast.add({ title: await work(), color: 'success' })
    return true
  }
  catch (e) {
    toast.add({ title: 'That didn\'t save', description: fetchProblem(e).message, color: 'error' })
    return false
  }
  finally {
    await refresh()
    busy.value = null
  }
}
const API = '/api/trip-days/field'
const take = (r: DeskReport) => run(`take-${r.id}`, async () => {
  const got = await $fetch<{ mine: boolean, by: string }>(`${API}/reports/${r.id}/take`, { method: 'POST' })
  return got.mine ? 'It\'s yours. Nobody else is called.' : `${got.by} has it already.`
})

/* ---- closing one, or saying a scout is safe: both a few words ---- */
const closing = ref<DeskReport | null>(null)
const safe = ref<DeskCheckIn | null>(null)
const words = ref('')
const wrong = computed(() => safe.value ? words.value.trim().length < REPORT_LIMITS.close ? 'Say how you know they are safe.' : null : closing.value ? closeProblem(closing.value.kind, words.value.trim()) : null)
async function finish() {
  const [r, s] = [closing.value, safe.value]
  const ok = await run('finish', async () => {
    await $fetch(r ? `${API}/reports/${r.id}/close` : `${API}/check-ins/${s!.id}/safe`, { method: 'POST', body: { note: words.value } })
    return r ? 'Closed.' : `${s!.scout} is safe. Nobody else is called.`
  })
  if (ok) closing.value = safe.value = null
}
/* ---- an issue on GitHub, in words read first ---- */
const issue = ref<DeskReport | null>(null)
const draft = reactive({ title: '', words: '' })
function startIssue(r: DeskReport) {
  Object.assign(draft, { title: (r.note ?? '').split('\n')[0]!.slice(0, 80), words: r.note ?? '' })
  issue.value = r
}
async function openIssue() {
  const id = issue.value!.id
  if (await run('issue', async () => `Issue #${(await $fetch<{ number: number }>(`${API}/reports/${id}/issue`, { method: 'POST', body: draft })).number} is open.`)) issue.value = null
}
/* ---- the week in groups (#1328) ---- */
const sortNow = () => run('sort', async () => {
  await $fetch(`${API}/sorting`, { method: 'POST', body: { do: 'sort' } })
  return 'Sorting. It takes a minute, and shows here by itself.'
})
const readIt = () => run('read', async () => {
  await $fetch(`${API}/sorting`, { method: 'POST', body: { do: 'read', madeAt: desk.value!.sorted!.last!.madeAt } })
  return 'Kept as read.'
})
onMounted(() => { if (route.query.report) document.getElementById(`report-${String(route.query.report)}`)?.scrollIntoView({ block: 'center' }) })
</script>

<template>
  <UDashboardPanel id="field-desk">
    <template #header>
      <UDashboardNavbar title="From the field">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton icon="i-lucide-arrow-left" label="Trip days" color="neutral" variant="ghost" :to="`/admin/${route.params.tenant_slug}/trip-days`" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex w-full max-w-3xl flex-col gap-6">
        <UAlert v-if="error && !desk" color="error" variant="subtle" title="Could not load this" :description="error.statusMessage || error.message" />
        <template v-else-if="desk">
          <UAlert v-if="stale" color="warning" variant="subtle" icon="i-lucide-wifi-off" :title="stale" />
          <UAlert v-if="!desk.on" color="neutral" variant="subtle" title="Field reports and check-ins are off" :description="desk.sysAdmin ? 'Scouts don\'t see them. Switch them on in System → Scouts, once the duty roster is set.' : 'Scouts don\'t see them.'" />

          <section class="flex flex-col gap-3" aria-labelledby="h-out">
            <h2 id="h-out" class="font-semibold text-highlighted">Out now</h2>
            <p v-if="!desk.out.length" class="text-sm text-muted">Nobody is checked in.</p>
            <article v-for="c in desk.out" :key="c.id" class="flex flex-col gap-3 rounded-xl border p-4" :class="c.missed ? 'border-2 border-error' : 'border-default'">
              <div>
                <h3 class="font-semibold text-highlighted">{{ c.scout }}<template v-if="c.missed"> hasn't checked out</template></h3>
                <p class="text-sm" :class="c.missed ? 'text-error' : 'text-muted'">Out since {{ timeWords(c.at, now) }}, back by {{ timeWords(c.backBy, now) }}</p>
              </div>
              <p class="break-words">{{ c.going }}</p>
              <div class="flex flex-wrap gap-2">
                <UButton v-if="c.phone" icon="i-lucide-phone" :label="`Ring ${c.phone}`" :color="c.missed ? 'primary' : 'neutral'" :variant="c.missed ? 'solid' : 'outline'" :to="`tel:${c.phone}`" external />
                <UButton v-if="c.where" icon="i-lucide-map-pin" label="Where they checked in" color="neutral" variant="outline" :to="`https://www.google.com/maps/search/?api=1&query=${c.where.lat},${c.where.lng}`" target="_blank" />
                <UButton icon="i-lucide-check" label="They are safe" color="neutral" variant="outline" @click="words = ''; safe = c" />
              </div>
            </article>
          </section>

          <section class="flex flex-col gap-3" aria-labelledby="h-open">
            <div>
              <h2 id="h-open" class="font-semibold text-highlighted">Reports</h2>
              <p v-if="week" class="text-sm text-muted">In the last 7 days: {{ week }}.</p>
            </div>
            <p v-if="!open.length" class="text-sm text-muted">Nothing is waiting.</p>
            <FieldReportRow v-for="r in open" :key="r.id" :report="r" :now="now" :sys-admin="desk.sysAdmin" :busy="busy" :here="route.query.report === r.id" @take="take(r)" @close="words = ''; closing = r" @issue="startIssue(r)" />
          </section>

          <FieldReportWeek v-if="desk.sorted && (desk.sorted.on || desk.sorted.last)" :on="desk.sorted.on" :last="desk.sorted.last" :now="now" :busy="busy" @sort="sortNow" @read="readIt" />

          <section v-if="closed.length" class="flex flex-col gap-3" aria-labelledby="h-closed">
            <h2 id="h-closed" class="font-semibold text-highlighted">Closed in the last 30 days</h2>
            <FieldReportRow v-for="r in closed" :key="r.id" :report="r" :now="now" :sys-admin="desk.sysAdmin" :busy="busy" :here="route.query.report === r.id" @issue="startIssue(r)" />
          </section>
        </template>
      </div>

      <UModal :open="!!closing || !!safe" :title="safe ? `${safe.scout} is safe?` : 'Close this report'" :description="safe ? 'Only once you, or somebody there, has spoken to them.' : closing?.kind === 'safety' ? 'A safety report can\'t be closed without saying what was done.' : 'Say what was done, if it helps the next person.'" @update:open="v => { if (!v) closing = safe = null }">
        <template #body>
          <UFormField :label="safe ? 'How do you know?' : 'What was done?'" help="Nothing about anyone's health."><UTextarea v-model="words" class="w-full" :rows="3" :maxlength="REPORT_LIMITS.note" /></UFormField>
        </template>
        <template #footer>
          <UButton :label="safe ? 'They are safe' : 'Close it'" :loading="busy === 'finish'" :disabled="!!wrong" @click="finish" />
          <UButton label="Go back" color="neutral" variant="ghost" @click="closing = safe = null" />
        </template>
      </UModal>

      <UModal :open="!!issue" title="Open a GitHub issue" description="Read it first: more people see an issue than see this page. The scout, the place and the photo stay here." @update:open="v => { if (!v) issue = null }">
        <template #body>
          <div class="flex flex-col gap-4">
            <UFormField label="Title"><UInput v-model="draft.title" class="w-full" :maxlength="REPORT_LIMITS.title" /></UFormField>
            <UFormField label="What was seen" help="No names or numbers."><UTextarea v-model="draft.words" class="w-full" :rows="5" :maxlength="REPORT_LIMITS.note" /></UFormField>
          </div>
        </template>
        <template #footer>
          <UButton label="Open the issue" :loading="busy === 'issue'" :disabled="draft.title.trim().length < 5 || draft.words.trim().length < 5" @click="openIssue" />
          <UButton label="Go back" color="neutral" variant="ghost" @click="issue = null" />
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
