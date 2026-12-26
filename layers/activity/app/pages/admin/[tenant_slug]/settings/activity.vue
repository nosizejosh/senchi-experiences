<script setup lang="ts">
/**
 * Settings → Activity (#991, D403; the "Activity" row of the canvas): what
 * happened in this organisation, newest first by day. A host's own, or a
 * partner's own and what a host asked of it. The filters are in the address,
 * so a reload, and coming back from a booking, keep them. docs/manual/42-activity.md
 */
import { ACTIVITY_KIND_WORDS, activityByDay } from '../../../../../shared/utils/activityWords'
import { activityGroups, activityLine, activityWhoOptions, OUTCOME_WORDS, type ActivityLine } from '../../../../../shared/utils/activityPage'
import { fetchProblem, STATUS_LABEL, staffCedis } from '../../../../../../booking/shared/utils/staff'

interface Feed { as: 'host' | 'partner', both: boolean, platform: string | null, mayDownload: boolean, people: Array<{ id: string, name: string }>, lines: ActivityLine[], next: string | null }

const route = useRoute()
const router = useRouter()
const toast = useToast()
const slug = computed(() => route.params.tenant_slug as string)

const FILTERS = ['kind', 'who', 'from', 'to', 'q'] as const
type Filter = typeof FILTERS[number]
const asked = computed(() => Object.fromEntries(FILTERS.map(k => [k, route.query[k]]).filter((e): e is [Filter, string] => typeof e[1] === 'string' && e[1] !== '')) as Partial<Record<Filter, string>>)
const filtering = computed(() => Object.keys(asked.value).length > 0)
const set = (change: Partial<Record<Filter, string | undefined>>) => router.replace({ query: { ...asked.value, ...change } })

const query = computed(() => ({ slug: slug.value, ...asked.value }))
const { data, error, status, refresh } = await useFetch<Feed>('/api/org/activity', { query })
const as = computed(() => data.value?.as ?? 'host')

// Older lines, one page at a time, dropped when the filters change
const older = ref<ActivityLine[]>([])
const next = ref<string | null>(null)
const loading = ref(false)
watch(data, (d) => { older.value = []; next.value = d?.next ?? null }, { immediate: true })
async function more() {
  if (!next.value || loading.value) return
  loading.value = true
  const from = data.value
  try {
    const page = await $fetch<Feed>('/api/org/activity', { query: { ...query.value, after: next.value } })
    // The filters changed while it was on its way
    if (from !== data.value) return
    older.value.push(...page.lines)
    next.value = page.next
  }
  catch (e) { toast.add({ title: fetchProblem(e).message, color: 'error' }) }
  finally { loading.value = false }
}
const days = computed(() => activityByDay([...(data.value?.lines ?? []), ...older.value].reverse()))
const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: day.slice(0, 4) === new Date().toISOString().slice(0, 4) ? undefined : 'numeric', timeZone: 'Africa/Accra' })
const words = (e: ActivityLine) => activityLine(e, { cedis: staffCedis, status: STATUS_LABEL })

const ANYONE = 'anyone'
const people = computed(() => [{ value: ANYONE, label: 'Anyone' }, ...(data.value?.people ?? []).map(p => ({ value: p.id, label: p.name })), ...activityWhoOptions(as.value, data.value?.both ?? false, data.value?.platform ?? null)])
const search = ref(asked.value.q ?? '')
watch(() => asked.value.q, (q) => { search.value = q ?? '' })

const downloading = ref(false)
async function download() {
  downloading.value = true
  try {
    const file = await $fetch<Blob>('/api/org/activity', { query: { ...query.value, format: 'csv' }, responseType: 'blob' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = `Activity ${slug.value}${asked.value.from ? ` from ${asked.value.from}` : ''}${asked.value.to ? ` to ${asked.value.to}` : ''}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
  }
  catch (e) {
    // The answer is a file even when it is a refusal: read what it says
    const said = (e as { data?: unknown }).data
    const message = said instanceof Blob ? await said.text().then(t => (JSON.parse(t) as { statusMessage?: string }).statusMessage).catch(() => undefined) : undefined
    toast.add({ title: message ?? fetchProblem(e).message, color: 'error' })
  }
  finally { downloading.value = false }
}
</script>

<template>
  <div>
    <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="font-semibold text-highlighted">Activity</h2>
        <p class="text-sm text-muted">{{ as === 'host' ? 'What you, your team, your partners and the site did, newest first, in Accra time.' : 'What you and your team did, what a host asked you, and what you were paid. Newest first, in Accra time.' }}</p>
      </div>
      <UButton v-if="data?.mayDownload" label="Download CSV" icon="i-lucide-download" color="neutral" variant="outline" class="min-h-11 sm:min-h-0" :loading="downloading" :disabled="!data.lines.length" @click="download" />
    </div>

    <div class="mb-3 flex flex-wrap items-end gap-2">
      <form role="search" class="w-full sm:w-72" @submit.prevent="set({ q: search.trim() || undefined })">
        <UFormField label="Search" name="q">
          <UInput v-model="search" type="search" maxlength="80" icon="i-lucide-search" :placeholder="as === 'host' ? 'Booking code, product or payment' : 'Booking code, product or payout'" class="w-full" @change="set({ q: search.trim() || undefined })" />
        </UFormField>
      </form>
      <UFormField label="Who" name="who" class="w-full sm:w-44">
        <USelect :model-value="asked.who ?? ANYONE" :items="people" value-key="value" class="w-full" aria-label="Who" @update:model-value="v => set({ who: v === ANYONE ? undefined : v })" />
      </UFormField>
      <UFormField label="From" name="from">
        <UInput type="date" :model-value="asked.from ?? ''" :max="asked.to" class="w-40" @change="set({ from: ($event.target as HTMLInputElement).value || undefined })" />
      </UFormField>
      <UFormField label="To" name="to">
        <UInput type="date" :model-value="asked.to ?? ''" :min="asked.from" class="w-40" @change="set({ to: ($event.target as HTMLInputElement).value || undefined })" />
      </UFormField>
    </div>

    <div class="mb-2 flex flex-wrap gap-2" role="group" aria-label="Show">
      <UButton size="sm" class="min-h-9" :variant="asked.kind ? 'outline' : 'solid'" :color="asked.kind ? 'neutral' : 'primary'" :aria-pressed="!asked.kind" label="Everything" @click="set({ kind: undefined })" />
      <UButton v-for="g in activityGroups(as)" :key="g.key" size="sm" class="min-h-9" :variant="asked.kind === g.key ? 'solid' : 'outline'" :color="asked.kind === g.key ? 'primary' : 'neutral'" :aria-pressed="asked.kind === g.key" :label="g.label" @click="set({ kind: asked.kind === g.key ? undefined : g.key })" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" class="mt-4" :title="fetchProblem(error).message" :actions="[{ label: 'Clear the filters', color: 'neutral', variant: 'outline', onClick: () => { router.replace({ query: {} }) } }, { label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => { refresh() } }]" />
    <div v-else :aria-busy="status === 'pending'" :class="status === 'pending' ? 'opacity-60' : ''">
      <p v-if="!days.length" class="mt-6 text-sm text-muted" data-activity-empty>
        {{ filtering ? 'Nothing matches these filters.' : 'Nothing yet. What happens from now on shows here.' }}
        <UButton v-if="filtering" variant="link" label="Clear them" class="p-0" @click="router.replace({ query: {} })" />
      </p>
      <section v-for="d in days" :key="d.day" data-activity-day>
        <h3 class="pt-4 pb-1 text-sm font-semibold text-highlighted">{{ dayWords(d.day) }}</h3>
        <ol class="divide-y divide-default border-y border-default text-sm">
          <!-- `relative`: hidden words (sr-only) hang on the nearest one, and would otherwise stretch the window past the panel that scrolls -->
          <li v-for="e in d.entries" :key="e.id" class="relative flex gap-3 py-2.5" :data-action="e.action">
            <time class="w-10 shrink-0 pt-1 text-muted tabular-nums" :datetime="e.at">{{ e.at.slice(11, 16) }}</time>
            <UIcon :name="ACTIVITY_KIND_WORDS[e.kind].icon" class="mt-1.5 size-4 shrink-0 text-muted" :aria-label="ACTIVITY_KIND_WORDS[e.kind].label" />
            <div class="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,1fr)_9rem_12rem] md:gap-4">
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-x-2">
                  <span class="font-medium text-highlighted">{{ words(e).what }}</span>
                  <UBadge v-if="OUTCOME_WORDS[e.outcome]" size="sm" variant="subtle" :color="e.outcome === 'failure' ? 'error' : e.outcome === 'pending' ? 'warning' : 'neutral'">{{ OUTCOME_WORDS[e.outcome] }}</UBadge>
                </p>
                <p v-if="words(e).more" class="break-words text-muted">{{ words(e).more }}</p>
              </div>
              <p class="break-words text-muted md:text-default" data-by><span class="sr-only">By </span>{{ e.by ?? 'The site' }}</p>
              <p class="min-w-0 break-words text-muted md:text-default">
                <template v-for="(a, i) in e.about" :key="a">
                  <template v-if="i">, </template><NuxtLink v-if="a === e.booking" :to="`/admin/${slug}/bookings/${a}`" class="text-highlighted underline underline-offset-2">{{ a }}</NuxtLink><template v-else>{{ a }}</template>
                </template>
              </p>
            </div>
          </li>
        </ol>
      </section>
      <UButton v-if="next" label="Show older" color="neutral" variant="outline" class="mt-4 min-h-11" :loading="loading" @click="more" />
    </div>
  </div>
</template>
