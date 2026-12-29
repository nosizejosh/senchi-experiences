<script setup lang="ts">
/**
 * System → Activity, what happened (#1036, D426): every line there is, newest
 * first by day, with a search that pulls a whole story by any of its keys.
 * The filters are in the address, so a story can be sent to someone and an
 * alert's link opens on it. docs/manual/44-system-activity.md
 */
import { ACTIVITY_KINDS } from '../../shared/utils/activity'
import { ACTIVITY_KIND_WORDS, activityByDay } from '../../shared/utils/activityWords'
import { OUTCOME_WORDS } from '../../shared/utils/activityPage'
import { PLATFORM_LEVELS, PLATFORM_OUTCOMES, PLATFORM_WHO, platformDetails, type PlatformLine } from '../../shared/utils/platformActivity'
import { fetchProblem, STATUS_LABEL, staffCedis } from '../../../booking/shared/utils/staff'

interface Feed { lines: PlatformLine[], next: string | null, organizations: Array<{ id: string, name: string }> }
const route = useRoute()
const router = useRouter()
const toast = useToast()

const FILTERS = ['q', 'kind', 'who', 'outcome', 'level', 'org', 'from', 'to'] as const
type Filter = typeof FILTERS[number]
const asked = computed(() => Object.fromEntries(FILTERS.map(k => [k, route.query[k]]).filter((e): e is [Filter, string] => typeof e[1] === 'string' && e[1] !== '')) as Partial<Record<Filter, string>>)
const filtering = computed(() => Object.keys(asked.value).length > 0)
const set = (change: Partial<Record<Filter, string | undefined>>) => router.replace({ query: { ...asked.value, ...change } })
/** One key's whole story: nothing else narrows it */
const pull = (key: string) => router.push({ query: { q: key } })

const { data, error, status, refresh } = await useFetch<Feed>('/api/admin/activity', { query: asked })
const older = ref<PlatformLine[]>([])
const next = ref<string | null>(null)
const loading = ref(false)
watch(data, (d) => { older.value = []; next.value = d?.next ?? null }, { immediate: true })
async function more() {
  if (!next.value || loading.value) return
  loading.value = true
  const from = data.value
  try {
    const page = await $fetch<Feed>('/api/admin/activity', { query: { ...asked.value, after: next.value } })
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
const words = (e: PlatformLine) => platformDetails(e, { cedis: staffCedis, status: STATUS_LABEL })

// A select can't hold an empty value
const ALL = 'all'
const pick = (k: Filter) => (v: string) => set({ [k]: v === ALL ? undefined : v })
const whoItems = computed(() => [{ value: ALL, label: 'Anyone' }, ...PLATFORM_WHO, ...(asked.value.who && !PLATFORM_WHO.some(w => w.value === asked.value.who) ? [{ value: asked.value.who, label: 'One person' }] : [])])
const orgItems = computed(() => [{ value: ALL, label: 'Every business' }, ...(data.value?.organizations ?? []).map(o => ({ value: o.id, label: o.name }))])
const outcomeItems: Array<{ value: string, label: string }> = [{ value: ALL, label: 'Any' }, ...PLATFORM_OUTCOMES]
const levelItems: Array<{ value: string, label: string }> = [{ value: ALL, label: 'Anyone' }, ...PLATFORM_LEVELS]
const search = ref(asked.value.q ?? '')
watch(() => asked.value.q, (q) => { search.value = q ?? '' })

const asking = ref(false)
const reason = ref('')
const downloading = ref(false)
async function download() {
  downloading.value = true
  try {
    const file = await $fetch<Blob>('/api/admin/activity/export', { method: 'POST', body: { filter: asked.value, reason: reason.value.trim() }, responseType: 'blob' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = `Activity${asked.value.from ? ` from ${asked.value.from}` : ''}${asked.value.to ? ` to ${asked.value.to}` : ''}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    asking.value = false
    reason.value = ''
  }
  catch (e) {
    // The answer is a file even when it is a refusal: read what it says
    const said = (e as { data?: unknown }).data
    const message = said instanceof Blob ? await said.text().then((t) => { const r = JSON.parse(t) as { statusMessage?: string, message?: string }; return r.statusMessage === 'Two-step sign-in required' ? 'Turn on two-step sign-in in Settings → Security first' : r.statusMessage }).catch(() => undefined) : undefined
    toast.add({ title: message ?? fetchProblem(e).message, color: 'error' })
  }
  finally { downloading.value = false }
}
</script>

<template>
  <div>
    <div class="mb-3 flex flex-wrap items-end gap-2">
      <form role="search" class="w-full sm:w-96" @submit.prevent="set({ q: search.trim() || undefined })">
        <UFormField label="Pull the story of" name="q">
          <UInput v-model="search" type="search" maxlength="120" icon="i-lucide-search" placeholder="Booking code, payment, Paystack number, name" class="w-full" @change="set({ q: search.trim() || undefined })" />
        </UFormField>
      </form>
      <UFormField label="Business" name="org" class="w-[calc(50%-0.25rem)] sm:w-48">
        <USelect :model-value="asked.org ?? ALL" :items="orgItems" value-key="value" class="w-full" aria-label="Business" @update:model-value="pick('org')" />
      </UFormField>
      <UFormField label="Who" name="who" class="w-[calc(50%-0.25rem)] sm:w-44">
        <USelect :model-value="asked.who ?? ALL" :items="whoItems" value-key="value" class="w-full" aria-label="Who" @update:model-value="pick('who')" />
      </UFormField>
      <UFormField label="Outcome" name="outcome" class="w-[calc(50%-0.25rem)] sm:w-36">
        <USelect :model-value="asked.outcome ?? ALL" :items="outcomeItems" value-key="value" class="w-full" aria-label="Outcome" @update:model-value="pick('outcome')" />
      </UFormField>
      <UFormField label="Seen by" name="level" class="w-[calc(50%-0.25rem)] sm:w-48">
        <USelect :model-value="asked.level ?? ALL" :items="levelItems" value-key="value" class="w-full" aria-label="Seen by" @update:model-value="pick('level')" />
      </UFormField>
      <UFormField label="From" name="from" class="w-[calc(50%-0.25rem)] sm:w-40">
        <UInput type="date" :model-value="asked.from ?? ''" :max="asked.to" class="w-full" @change="set({ from: ($event.target as HTMLInputElement).value || undefined })" />
      </UFormField>
      <UFormField label="To" name="to" class="w-[calc(50%-0.25rem)] sm:w-40">
        <UInput type="date" :model-value="asked.to ?? ''" :min="asked.from" class="w-full" @change="set({ to: ($event.target as HTMLInputElement).value || undefined })" />
      </UFormField>
      <UButton label="Download CSV" icon="i-lucide-download" color="neutral" variant="outline" class="min-h-11 sm:min-h-0" :disabled="!data?.lines.length" @click="asking = true" />
    </div>

    <div class="mb-2 flex flex-wrap gap-2" role="group" aria-label="Show">
      <UButton size="sm" class="min-h-9" :variant="asked.kind ? 'outline' : 'solid'" :color="asked.kind ? 'neutral' : 'primary'" :aria-pressed="!asked.kind" label="Everything" @click="set({ kind: undefined })" />
      <UButton v-for="k in ACTIVITY_KINDS" :key="k" size="sm" class="min-h-9" :variant="asked.kind === k ? 'solid' : 'outline'" :color="asked.kind === k ? 'primary' : 'neutral'" :aria-pressed="asked.kind === k" :label="ACTIVITY_KIND_WORDS[k].label" @click="set({ kind: asked.kind === k ? undefined : k })" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" class="mt-4" :title="fetchProblem(error).message" :actions="[{ label: 'Clear the filters', color: 'neutral', variant: 'outline', onClick: () => { router.replace({ query: {} }) } }, { label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => { refresh() } }]" />
    <div v-else :aria-busy="status === 'pending'" :class="status === 'pending' ? 'opacity-60' : ''">
      <p v-if="!days.length" class="mt-6 text-sm text-muted" data-activity-empty>
        {{ filtering ? 'Nothing matches.' : 'Nothing yet. What happens from now on shows here.' }}
        <UButton v-if="filtering" variant="link" label="Clear the filters" class="p-0" @click="router.replace({ query: {} })" />
      </p>
      <section v-for="d in days" :key="d.day" data-activity-day>
        <h3 class="pt-4 pb-1 text-sm font-semibold text-highlighted">{{ dayWords(d.day) }}</h3>
        <ol class="divide-y divide-default border-y border-default text-sm">
          <!-- `relative`: hidden words (sr-only) hang on the nearest one -->
          <li v-for="e in d.entries" :key="e.id" class="relative flex gap-3 py-2.5" :data-action="e.action">
            <time class="w-10 shrink-0 pt-1 text-muted tabular-nums" :datetime="e.at">{{ e.at.slice(11, 16) }}</time>
            <UIcon :name="ACTIVITY_KIND_WORDS[e.kind].icon" class="mt-1.5 size-4 shrink-0 text-muted" :aria-label="ACTIVITY_KIND_WORDS[e.kind].label" />
            <div class="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,1fr)_11rem_12rem] md:gap-4">
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-x-2">
                  <span class="font-medium text-highlighted">{{ words(e).what }}</span>
                  <UBadge v-if="OUTCOME_WORDS[e.outcome]" size="sm" variant="subtle" :color="e.outcome === 'failure' ? 'error' : e.outcome === 'pending' ? 'warning' : 'neutral'">{{ OUTCOME_WORDS[e.outcome] }}</UBadge>
                  <UBadge v-if="e.level === 'platform'" size="sm" variant="outline" color="neutral">Only 82Brands</UBadge>
                </p>
                <p v-if="words(e).more" class="break-words text-muted">{{ words(e).more }}</p>
                <p v-if="e.reason" class="break-words"><span class="text-muted">Why: </span>{{ e.reason }}</p>
                <p v-if="e.error" class="break-words"><span class="text-muted">Answer: </span>{{ e.error }}</p>
                <details class="mt-0.5">
                  <summary class="w-fit cursor-pointer py-1 text-xs text-muted hover:text-default">What it belongs to</summary>
                  <dl class="mt-1 space-y-1 rounded-md bg-muted px-3 py-2 text-xs">
                    <div v-for="k in e.keys" :key="k.label" class="sm:flex sm:gap-3">
                      <dt class="shrink-0 text-muted sm:w-28">{{ k.label }}</dt>
                      <dd class="min-w-0"><button type="button" class="break-all text-left tabular-nums text-highlighted underline underline-offset-2" :aria-label="`Pull the story of ${k.label} ${k.value}`" @click="pull(k.value)">{{ k.value }}</button></dd>
                    </div>
                  </dl>
                </details>
              </div>
              <p class="break-words text-muted md:text-default" data-by><span class="sr-only">By </span>{{ e.by ?? 'The site' }}</p>
              <p class="min-w-0 break-words text-muted md:text-default">
                <NuxtLink v-if="e.bookingCode && e.organization" :to="`/admin/${e.organization.slug}/bookings/${e.bookingCode}`" class="text-highlighted underline underline-offset-2">{{ e.bookingCode }}</NuxtLink><template v-if="e.bookingCode && e.organization">, </template>
                {{ [...(e.organization ? [e.organization.name] : []), ...(e.partner ? [e.partner] : []), ...e.about].join(', ') }}
              </p>
            </div>
          </li>
        </ol>
      </section>
      <UButton v-if="next" label="Show older" color="neutral" variant="outline" class="mt-4 min-h-11" :loading="loading" @click="more" />
    </div>

    <UModal v-model:open="asking" title="Download the activity" description="The lines your filters show, with who did each. It leaves our care, so say why: your reason is kept beside the line that says you did, as you type it, so leave guests' names out.">
      <template #body>
        <UFormField label="Why" name="reason"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="asking = false" />
          <UButton label="Download" icon="i-lucide-download" :disabled="reason.trim().length < 3" :loading="downloading" @click="download" />
        </div>
      </template>
    </UModal>
  </div>
</template>
