<script setup lang="ts">
/**
 * System → Suggestions (#216, D48): the points the stay suggestions give,
 * tuned without a release. Try a trip on the right and see each stay's score
 * and where it came from, with the points as they are on the left (saved or
 * not). Save applies them to guests within a minute; every save is audited.
 * Sys-admins only (server middleware refuses everyone else, D27).
 */
type Weights = Record<string, number>
interface Setting { weights: Weights, defaults: Weights, labels: Record<string, string>, updatedAt: string | null }
interface Option {
  key: string
  score: number
  breakdown: Array<{ label: string, points: number }>
  why: string[]
  tight: boolean
  totalPesewas: number | null
  picks: Array<{ slug: string, name: string, partnerName: string, guests: number, rooms: number }>
}
interface ThemeCard { slug: string, name: string, status: string }

const toast = useToast()
const { data: setting, refresh } = await useFetch<Setting>('/api/admin/suggestions')
const { data: themes } = await useFetch<ThemeCard[]>('/api/themes', { default: () => [] })

const w = reactive<Weights>({})
watch(setting, (s) => { if (s) Object.assign(w, s.weights) }, { immediate: true })
const changed = computed(() => !!setting.value && Object.keys(setting.value.weights).some(k => w[k] !== setting.value!.weights[k]))

const GROUPS: Array<{ title: string, keys: string[] }> = [
  { title: 'The trip', keys: ['occasion', 'ownPick'] },
  { title: 'Feel', keys: ['feelMatch', 'feelOpposite'] },
  { title: 'Spend', keys: ['spendMatch', 'spendBelow', 'spendAbove'] },
  { title: 'Beds and units', keys: ['emptyBed', 'emptyBedCap', 'extraUnit', 'tight'] },
  { title: 'Who and how', keys: ['hostOwn', 'onRequest'] }
]
/** The band limits are pesewas in the setting, cedis on the page */
const lightCedis = computed({ get: () => (w.bandLightUpTo ?? 0) / 100, set: (v: number) => { w.bandLightUpTo = Math.round((v || 0) * 100) } })
const middleCedis = computed({ get: () => (w.bandMiddleUpTo ?? 0) / 100, set: (v: number) => { w.bandMiddleUpTo = Math.round((v || 0) * 100) } })

/* Try a trip (select values can't be empty strings in Nuxt UI, so "any" stands for none) */
const nextSaturday = () => {
  const d = new Date(Date.now() + 2 * 86_400_000)
  while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
const trip = reactive({ occasion: 'stay-by-the-volta', date: nextSaturday(), nights: 1, guests: 2, spend: 'any' as 'any' | 'light' | 'middle' | 'treat', feel: 'any' as 'any' | 'quiet' | 'lively' })
const occasions = computed(() => (themes.value ?? []).filter(t => t.status === 'bookable').map(t => ({ label: t.name, value: t.slug })))
const results = ref<Option[]>([])
const loading = ref(false)
const previewError = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
async function preview() {
  loading.value = true
  previewError.value = ''
  try {
    const res = await $fetch<{ options: Option[] }>('/api/admin/suggestions/preview', {
      method: 'POST',
      body: { date: trip.date, nights: trip.nights, guests: trip.guests, occasion: trip.occasion || undefined, spend: trip.spend === 'any' ? undefined : trip.spend, feel: trip.feel === 'any' ? undefined : trip.feel, weights: { ...w } }
    })
    results.value = res.options
  }
  catch (caught) {
    const e = asApiError(caught)
    previewError.value = e?.data?.statusMessage ?? 'Could not rank the stays'
  }
  finally {
    loading.value = false
  }
}
watch([trip, w], () => {
  clearTimeout(timer)
  timer = setTimeout(preview, 300)
}, { deep: true, immediate: true })

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    const res = await $fetch<{ changed: string[] }>('/api/admin/suggestions', { method: 'PUT', body: { ...w } })
    await refresh()
    toast.add({ title: 'Saved', description: res.changed.length ? res.changed.join(', ') : 'Nothing changed', color: 'success' })
  }
  catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.data?.statusMessage ?? 'Could not save', color: 'error' })
  }
  finally {
    saving.value = false
  }
}
const toDefaults = () => { if (setting.value) Object.assign(w, setting.value.defaults) }
const undoChanges = () => { if (setting.value) Object.assign(w, setting.value.weights) }
const names = (o: Option) => o.picks.map(p => o.picks.length > 1 ? `${p.name} (${p.guests})` : p.name).join(' + ')
const signed = (n: number) => (n > 0 ? `+${n}` : String(n))
</script>

<template>
  <div class="p-4 sm:p-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold text-highlighted">Suggestions</h1>
      <p class="text-sm text-muted max-w-3xl">
        The points the planner gives when it picks a stay for a trip. Change them on the left and the ranking on the right updates at once,
        before anything is saved. Saving applies them to guests within a minute, and the change is recorded in the audit log.
      </p>
      <p v-if="setting?.updatedAt" class="mt-1 text-xs text-muted">Last saved {{ new Date(setting.updatedAt).toLocaleString('en-GB') }}</p>
      <p v-else class="mt-1 text-xs text-muted">Using the defaults: nothing saved yet.</p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <UCard>
        <template #header><h2 class="font-semibold">Points</h2></template>
        <div v-if="setting" class="space-y-5">
          <fieldset v-for="g in GROUPS" :key="g.title">
            <legend class="text-sm font-semibold mb-2">{{ g.title }}</legend>
            <div class="space-y-2">
              <UFormField v-for="k in g.keys" :key="k" :label="setting.labels[k]" :hint="w[k] !== setting.defaults[k] ? `default ${setting.defaults[k]}` : undefined" orientation="horizontal" class="justify-between">
                <UInputNumber v-model="w[k]" :min="0" :max="20" class="w-28" />
              </UFormField>
            </div>
          </fieldset>
          <fieldset>
            <legend class="text-sm font-semibold mb-2">Price bands, when a stay has none set</legend>
            <p class="text-xs text-muted mb-2">The price a guest a night, in cedis.</p>
            <div class="grid grid-cols-2 gap-3">
              <UFormField label="Light up to"><UInputNumber v-model="lightCedis" :min="0" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" /></UFormField>
              <UFormField label="Middle up to"><UInputNumber v-model="middleCedis" :min="0" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" /></UFormField>
            </div>
          </fieldset>
          <div class="flex flex-wrap gap-2 pt-2">
            <UButton label="Save" icon="i-lucide-save" :loading="saving" :disabled="!changed" @click="save" />
            <UButton label="Undo changes" color="neutral" variant="outline" :disabled="!changed" @click="undoChanges" />
            <UButton label="Back to the defaults" color="neutral" variant="ghost" @click="toDefaults" />
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Try a trip</h2>
          <p class="text-sm text-muted">With the points as they are on the left{{ changed ? ' (not saved yet)' : '' }}.</p>
        </template>
        <div class="grid gap-3 grid-cols-2 sm:grid-cols-3">
          <UFormField label="Occasion" class="col-span-2 sm:col-span-3"><USelect v-model="trip.occasion" :items="occasions" class="w-full" /></UFormField>
          <UFormField label="Arrive"><UInput v-model="trip.date" type="date" class="w-full" /></UFormField>
          <UFormField label="Nights"><UInputNumber v-model="trip.nights" :min="1" :max="14" class="w-full" /></UFormField>
          <UFormField label="People"><UInputNumber v-model="trip.guests" :min="1" :max="200" class="w-full" /></UFormField>
          <UFormField label="Spend"><USelect v-model="trip.spend" :items="[{ label: 'Any', value: 'any' }, { label: 'Light', value: 'light' }, { label: 'Middle', value: 'middle' }, { label: 'A treat', value: 'treat' }]" class="w-full" /></UFormField>
          <UFormField label="Feel"><USelect v-model="trip.feel" :items="[{ label: 'Any', value: 'any' }, { label: 'Quiet', value: 'quiet' }, { label: 'Lively', value: 'lively' }]" class="w-full" /></UFormField>
        </div>
        <p v-if="previewError" class="mt-4 text-sm text-error" role="status">{{ previewError }}</p>
        <ol v-else class="mt-4 space-y-3" :aria-busy="loading">
          <li v-for="(o, i) in results" :key="o.key" class="rounded-md border border-default p-3">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <p class="font-semibold"><span class="text-muted tabular-nums">{{ i + 1 }}.</span> {{ names(o) }}</p>
              <p class="text-sm tabular-nums"><span class="font-semibold">{{ signed(o.score) }} points</span><template v-if="o.totalPesewas != null"> · {{ formatCedis(o.totalPesewas) }}</template></p>
            </div>
            <p class="mt-1 text-sm text-muted">{{ o.picks[0]?.partnerName }} · {{ o.why.join(', ') }}</p>
            <ul class="mt-2 flex flex-wrap gap-1.5">
              <li v-for="b in o.breakdown" :key="b.label">
                <UBadge :color="b.points > 0 ? 'success' : 'error'" variant="subtle" :label="`${b.label} ${signed(b.points)}`" />
              </li>
              <li v-if="!o.breakdown.length"><UBadge color="neutral" variant="subtle" label="No points either way" /></li>
            </ul>
          </li>
          <li v-if="!loading && !results.length" class="text-sm text-muted">No published stay sleeps this group on those nights.</li>
        </ol>
      </UCard>
    </div>
  </div>
</template>
