<script setup lang="ts">
/**
 * The runbooks and the emergency numbers (#1113, D476): everyone on duty reads
 * them; a sys-admin with two-step sign-in changes them. Every version stays,
 * and an old one can be brought back as the next. docs/manual/82-trip-days.md
 */
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { INCIDENT_KINDS, TROUBLE_WORDS, MESSAGE_MAX, rungWords, STEP_OPENS, STEP_OPENS_WORDS, type Emergency, type Runbook, type StepOpens } from '../../../../../shared/utils/runbooks'

type Kind = typeof INCIDENT_KINDS[number] | 'emergency'
interface Version { version: number, content: Runbook | Emergency, reason: string, by: string | null, at: string | null }
interface Loaded { kind: Kind, canEdit: boolean, numberDays: number, versions: Version[] }
const route = useRoute()
const toast = useToast()
const kinds = [{ value: 'emergency' as Kind, label: 'Emergency numbers' }, ...INCIDENT_KINDS.map(k => ({ value: k as Kind, label: TROUBLE_WORDS[k].label }))]
const kind = ref<Kind>(kinds.find(k => k.value === route.query.kind)?.value ?? 'emergency')
const { data, error } = await useFetch<Loaded>(() => `/api/trip-days/runbooks/${kind.value}`)
const today = new Date().toISOString().slice(0, 10)

function copy(v: Runbook | Emergency): Runbook | Emergency { return JSON.parse(JSON.stringify(v)) }
const draft = ref<Runbook | Emergency | null>(null)
const editing = computed(() => draft.value !== null)
const book = computed(() => (draft.value ?? data.value?.versions[0]?.content) as Runbook)
const numbers = computed(() => (draft.value ?? data.value?.versions[0]?.content) as Emergency)
const reason = ref('')
const busy = ref(false)
const problem = ref('')
watch(kind, () => { draft.value = null; problem.value = ''; reason.value = '' })
function edit(from?: Version) {
  draft.value = copy((from ?? data.value!.versions[0]!).content)
  reason.value = from ? `Back to version ${from.version}` : ''
  problem.value = ''
}
async function save() {
  busy.value = true
  problem.value = ''
  try {
    data.value = await $fetch<Loaded>(`/api/trip-days/runbooks/${kind.value}`, { method: 'PUT', body: { content: draft.value, reason: reason.value, basedOn: data.value!.versions[0]!.version } })
    draft.value = null
    toast.add({ title: 'Saved. It is what whoever is on duty sees from now on.', color: 'success' })
  }
  catch (e) { problem.value = fetchProblem(e).message }
  busy.value = false
}
const opensItems = [{ value: 'none', label: 'Nothing' }, ...STEP_OPENS.map(o => ({ value: o as string, label: STEP_OPENS_WORDS[o] }))]
const setOpens = (n: number, v: string) => { book.value.steps[n]!.opens = v === 'none' ? null : v as StepOpens }
const move = (n: number, by: number) => { const [s] = book.value.steps.splice(n, 1); book.value.steps.splice(n + by, 0, s!) }
const addStep = () => book.value.steps.push({ id: `s-${crypto.randomUUID().slice(0, 8)}`, text: '', opens: null })
/** A number changed is a number nobody has rung */
const changed = (x: { rungOn: string | null }) => { x.rungOn = null }
const place = (h: Emergency['hospitals'][number]) => h.lat == null ? '' : `${h.lat}, ${h.lng}`
/* Hospitals our scouts proved (#1306) */
const { data: places } = useFetch<{ places: Array<{ name: string, use: string, lat: number, lng: number }> }>('/api/places/proven', { key: 'proven-places', server: false, lazy: true })
const proven = computed(() => (places.value?.places ?? []).filter(p => p.use === 'hospital' && !numbers.value.hospitals.some(h => h.lat === p.lat && h.lng === p.lng)).map(p => ({ label: p.name, place: p })))
const addProven = (x: { place: { name: string, lat: number, lng: number } } | undefined) => { if (x) numbers.value.hospitals.push({ name: x.place.name, address: '', lat: x.place.lat, lng: x.place.lng, number: null, rungOn: null }) }
function setPlace(h: Emergency['hospitals'][number], v: string) {
  const [lat, lng] = v.split(',').map(x => Number(x.trim()))
  const ok = v.trim() !== '' && Number.isFinite(lat) && Number.isFinite(lng)
  h.lat = ok ? lat! : null
  h.lng = ok ? lng! : null
}
</script>

<template>
  <UDashboardPanel id="trip-runbooks">
    <template #header>
      <UDashboardNavbar title="Runbooks">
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
      <div class="flex w-full max-w-2xl flex-col gap-4">
        <UFormField label="Runbook"><USelect v-model="kind" :items="kinds" class="w-full sm:w-72" :disabled="editing" /></UFormField>
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load it" :description="error.statusMessage || error.message" />
        <template v-else-if="data && data.kind === kind">
          <UAlert v-if="problem" color="error" variant="subtle" title="Not saved" :description="problem" />
          <form class="flex flex-col gap-4" @submit.prevent="save">
            <template v-if="kind === 'emergency'">
              <p class="text-sm text-muted">Shown first when somebody is hurt. Ring each one, then put the day you did.</p>
              <h2 class="font-semibold">Numbers, the first to ring on top</h2>
              <ul class="flex flex-col gap-2">
                <li v-for="(n, k) in numbers.numbers" :key="k" class="rounded-lg border border-default p-3">
                  <div v-if="editing" class="grid gap-2 sm:grid-cols-3">
                    <UFormField label="Name"><UInput v-model="n.name" class="w-full" /></UFormField>
                    <UFormField label="Number"><UInput v-model="n.number" type="tel" class="w-full" @update:model-value="changed(n)" /></UFormField>
                    <UFormField label="Last rung on"><UInput :model-value="n.rungOn ?? ''" type="date" :max="today" class="w-full" @update:model-value="v => { n.rungOn = v ? String(v) : null }" /></UFormField>
                    <UButton color="error" variant="ghost" size="sm" class="w-fit" label="Take it off" @click="numbers.numbers.splice(k, 1)" />
                  </div>
                  <p v-else><b>{{ n.name }}: {{ n.number }}</b> <span class="text-sm" :class="n.rungOn ? 'text-muted' : 'font-medium text-warning'">{{ rungWords(n.rungOn, today, data.numberDays).words }}</span></p>
                </li>
              </ul>
              <UButton v-if="editing" color="neutral" variant="outline" icon="i-lucide-plus" label="Add a number" class="w-fit" @click="numbers.numbers.push({ name: '', number: '', rungOn: null })" />
              <h2 class="font-semibold">Hospitals</h2>
              <ul class="flex flex-col gap-2">
                <li v-for="(h, k) in numbers.hospitals" :key="k" class="rounded-lg border border-default p-3">
                  <div v-if="editing" class="grid gap-2 sm:grid-cols-2">
                    <UFormField label="Name"><UInput v-model="h.name" class="w-full" /></UFormField>
                    <UFormField label="Address"><UInput v-model="h.address" class="w-full" /></UFormField>
                    <UFormField label="Number"><UInput :model-value="h.number ?? ''" type="tel" class="w-full" @update:model-value="v => { h.number = String(v) || null; changed(h) }" /></UFormField>
                    <UFormField label="Last rung on"><UInput :model-value="h.rungOn ?? ''" type="date" :max="today" class="w-full" @update:model-value="v => { h.rungOn = v ? String(v) : null }" /></UFormField>
                    <UFormField label="Place on the map" help="In Google Maps, press and hold on it and copy the two numbers." class="sm:col-span-2"><UInput :model-value="place(h)" placeholder="6.2636, 0.0585" class="w-full" @change="e => setPlace(h, (e.target as HTMLInputElement).value)" /></UFormField>
                    <UButton color="error" variant="ghost" size="sm" class="w-fit" label="Take it off" @click="numbers.hospitals.splice(k, 1)" />
                  </div>
                  <template v-else>
                    <p><b>{{ h.name }}</b><template v-if="h.number">: {{ h.number }}</template> <span class="text-sm" :class="h.rungOn ? 'text-muted' : 'font-medium text-warning'">{{ h.number ? rungWords(h.rungOn, today, data.numberDays).words : 'No number yet' }}</span></p>
                    <p class="text-sm text-muted">{{ h.address }}{{ h.lat == null ? ' · not on the map yet' : '' }}</p>
                  </template>
                </li>
              </ul>
              <UFormField v-if="editing && proven.length" label="Add one a scout has stood at" help="Its name and place come with it. Its number doesn't: find it, ring it, then write the day." class="max-w-md"><USelectMenu :model-value="undefined" :items="proven" placeholder="Choose a place" class="w-full" @update:model-value="addProven" /></UFormField>
              <UButton v-if="editing" color="neutral" variant="outline" icon="i-lucide-plus" label="Add a hospital" class="w-fit" @click="numbers.hospitals.push({ name: '', address: '', lat: null, lng: null, number: null, rungOn: null })" />
            </template>
            <template v-else>
              <ol class="flex flex-col gap-2" aria-label="Steps">
                <li v-for="(s, n) in book.steps" :key="s.id" class="rounded-lg border border-default p-3">
                  <div v-if="editing" class="flex flex-col gap-2">
                    <UTextarea v-model="s.text" :rows="2" class="w-full" maxlength="300" :aria-label="`Step ${n + 1}`" />
                    <div class="flex flex-wrap items-center gap-2">
                      <USelect :model-value="s.opens ?? 'none'" :items="opensItems" class="w-52" :aria-label="`What step ${n + 1} opens`" @update:model-value="v => setOpens(n, String(v))" />
                      <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-arrow-up" :aria-label="`Step ${n + 1} earlier`" :disabled="n === 0" @click="move(n, -1)" />
                      <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-arrow-down" :aria-label="`Step ${n + 1} later`" :disabled="n === book.steps.length - 1" @click="move(n, 1)" />
                      <UButton size="sm" color="error" variant="ghost" icon="i-lucide-x" :aria-label="`Take step ${n + 1} out`" @click="book.steps.splice(n, 1)" />
                    </div>
                  </div>
                  <p v-else>{{ n + 1 }}. {{ s.text }} <span v-if="s.opens" class="text-sm text-muted">· {{ STEP_OPENS_WORDS[s.opens] }}</span></p>
                </li>
              </ol>
              <UButton v-if="editing" color="neutral" variant="outline" icon="i-lucide-plus" label="Add a step" class="w-fit" @click="addStep" />
              <UFormField v-if="editing" label="Message to the guest" :help="'{name}, {stop} and {time} are filled in. Leave it empty where they should be rung.'">
                <UTextarea v-model="book.message" :rows="3" class="w-full" :maxlength="MESSAGE_MAX" />
              </UFormField>
              <div v-else>
                <h2 class="font-semibold">Message to the guest</h2>
                <p class="text-sm">{{ book.message || 'None: ring them.' }}</p>
              </div>
            </template>
            <template v-if="editing">
              <UFormField label="Why" required><UInput v-model="reason" class="w-full" maxlength="300" /></UFormField>
              <div class="flex gap-2">
                <UButton type="submit" label="Save" :loading="busy" :disabled="reason.trim().length < 3" />
                <UButton label="Cancel" color="neutral" variant="ghost" @click="draft = null" />
              </div>
            </template>
            <UButton v-else-if="data.canEdit" icon="i-lucide-pencil" label="Change it" class="w-fit" @click="edit()" />
          </form>
          <section class="flex flex-col gap-2">
            <h2 class="font-semibold">History</h2>
            <ol class="flex flex-col divide-y divide-default text-sm">
              <li v-for="(v, n) in data.versions" :key="v.version" class="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{{ v.version ? `Version ${v.version}` : 'As it began' }}<template v-if="v.at"> · {{ v.at.slice(0, 10) }} · {{ v.by }} · {{ v.reason }}</template></span>
                <UButton v-if="n > 0 && data.canEdit && !editing" size="xs" color="neutral" variant="outline" :label="v.version ? `Start from version ${v.version}` : 'Start from the first'" @click="edit(v)" />
              </li>
            </ol>
          </section>
        </template>
      </div>
    </template>
  </UDashboardPanel>
</template>
