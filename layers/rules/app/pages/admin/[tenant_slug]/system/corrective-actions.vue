<script setup lang="ts">
/**
 * System → Corrective actions (#1126, D478, D479): each failure the app
 * found, the step it is at and by when; the causes that keep coming back; what
 * opens one, and whose they are. Sys-admins only (server middleware and the
 * API both check). docs/manual/83-corrective-actions.md
 */
import type { CorrectiveActions } from '../../../../../server/utils/correctiveActions'
import { CORRECTIVE_CAUSES, CORRECTIVE_KINDS, CORRECTIVE_STEPS } from '../../../../../shared/utils/correctiveAction'

const toast = useToast()
const { data, refresh, pending, error } = await useFetch<CorrectiveActions>('/api/admin/corrective-actions', { key: 'admin-corrective-actions' })
const route = useRoute()
const router = useRouter()
const all = computed(() => [...(data.value?.records ?? []), ...(data.value?.over ?? [])])
/** ?open=12 opens a record, so a link from the control room or a chat leads to it */
const opened = computed(() => all.value.find(r => String(r.number) === route.query.open) ?? null)
const open = (n: number | null) => router.replace({ query: { ...route.query, open: n == null ? undefined : String(n) } })
const others = computed(() => opened.value?.bookingCode ? all.value.filter(r => r.bookingCode === opened.value!.bookingCode && r.id !== opened.value!.id) : [])

type Record = CorrectiveActions['records'][number]
const waiting = computed(() => (data.value?.records ?? []).filter(r => r.open || r.asked))
const closed = computed(() => (data.value?.records ?? []).filter(r => !r.open && !r.asked))
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const by = (r: Record) => r.late ? `late since ${when(r.due!)}` : r.open ? `by ${when(r.due!)}` : r.asked ? 'you say whether it held' : `looked at again on ${day(r.checkFrom!)}`

const looking = ref(false)
async function look() {
  looking.value = true
  try {
    await $fetch('/api/admin/corrective-actions/look', { method: 'POST' })
    toast.add({ title: 'Looking now', description: 'Refresh in a moment.', color: 'success' })
  }
  catch (e) {
    toast.add({ title: 'It didn\'t start', description: (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.', color: 'error' })
  }
  finally {
    looking.value = false
  }
}

const review = ref<CorrectiveActions['reviews'][number] | null>(null)
const words = ref('')
const busy = ref(false)
const problem = ref('')
async function reviewed() {
  busy.value = true
  problem.value = ''
  try {
    await $fetch(`/api/admin/corrective-actions/reviews/${review.value!.id}/done` as string, { method: 'POST', body: { words: words.value } })
    toast.add({ title: 'Kept. The count starts again', color: 'success' })
    review.value = null
    words.value = ''
    await refresh()
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t save. Try again.'
  }
  finally {
    busy.value = false
  }
}
const COUNTS = [['open', 'Open'], ['late', 'Late'], ['recurred', 'Came back'], ['asked', 'To check']] as const
</script>

<template>
  <div class="space-y-8 p-4" data-corrective-actions>
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Corrective actions</h1>
        <p class="max-w-3xl text-sm text-muted">Each failure the app found, until something lasting has changed and it is shown to have held. The app opens them; you can't, so none waits on anyone's memory.</p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The corrective actions didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <UAlert v-if="data.look.scanProblem" color="warning" variant="subtle" icon="i-lucide-shield-alert" title="The security scan's findings can't be read" :description="`${data.look.scanProblem}. ${data.look.scanAt ? `Last read ${when(data.look.scanAt)}.` : 'They have never been read.'} It is tried again every few hours.`" />
      <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div v-for="[k, label] in COUNTS" :key="k" class="rounded-lg border border-default p-3" :data-count="k"><dt class="text-sm text-muted">{{ label }}</dt><dd class="text-2xl font-semibold tabular-nums" :class="k === 'late' && data.counts.late ? 'text-error' : 'text-highlighted'">{{ data.counts[k] }}</dd></div>
      </dl>

      <section v-if="data.reviews.length" class="space-y-2" aria-labelledby="corrective-causes">
        <h2 id="corrective-causes" class="text-base font-semibold text-highlighted">One cause, too many times</h2>
        <ul class="divide-y divide-default rounded-lg border border-default">
          <li v-for="r in data.reviews" :key="r.id" class="flex flex-wrap items-center justify-between gap-3 p-3 text-sm" :data-review="r.cause">
            <div class="min-w-0"><p class="font-medium text-highlighted">{{ CORRECTIVE_CAUSES[r.cause] }}</p><p class="text-muted">{{ r.numbers.length }} records: <button v-for="n in r.numbers" :key="n" type="button" class="mr-2 text-primary underline" @click="open(n)">#{{ n }}</button></p></div>
            <UButton label="I looked at them together" size="sm" color="neutral" variant="outline" @click="review = r" />
          </li>
        </ul>
      </section>

      <section class="space-y-2" aria-labelledby="corrective-waiting">
        <div class="flex items-center justify-between gap-2">
          <h2 id="corrective-waiting" class="text-base font-semibold text-highlighted">Waiting for you ({{ waiting.length }})</h2>
          <UButton label="Look now" icon="i-lucide-search" size="sm" color="neutral" variant="outline" :loading="looking" @click="look" />
        </div>
        <p v-if="!waiting.length" class="text-sm text-muted">Nothing is open.{{ data.look.since ? ` The app looks each hour, at what has happened since ${day(data.look.since)}.` : ' The app looks for the first time within the hour.' }}</p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default">
          <li v-for="r in waiting" :key="r.id" :data-corrective="r.number" :data-step="r.step">
            <button type="button" class="flex w-full items-start justify-between gap-3 p-3 text-left text-sm hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary" @click="open(r.number)">
              <span class="min-w-0">
                <span class="block font-medium text-highlighted"><span class="font-mono">#{{ r.number }}</span> · {{ r.title }}</span>
                <span class="block text-muted">{{ CORRECTIVE_STEPS[r.step].label }}, <span :class="r.late ? 'font-medium text-error' : ''">{{ by(r) }}</span></span>
                <span class="block text-xs text-muted">{{ CORRECTIVE_KINDS[r.kind].label }}<template v-if="r.bookingCode"> · {{ r.bookingCode }}</template> · {{ r.owner }}</span>
              </span>
              <span class="flex shrink-0 flex-col items-end gap-1"><UBadge v-if="r.late" label="Late" color="error" variant="subtle" /><UBadge v-if="r.round > 1" label="Came back" color="warning" variant="subtle" /></span>
            </button>
          </li>
        </ul>
      </section>

      <section v-if="closed.length" class="space-y-2" aria-labelledby="corrective-closed">
        <h2 id="corrective-closed" class="text-base font-semibold text-highlighted">Closed, and being watched ({{ closed.length }})</h2>
        <ul class="divide-y divide-default rounded-lg border border-default">
          <li v-for="r in closed" :key="r.id" :data-corrective="r.number" :data-step="r.step">
            <button type="button" class="block w-full p-3 text-left text-sm hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary" @click="open(r.number)"><span class="block font-medium text-highlighted"><span class="font-mono">#{{ r.number }}</span> · {{ r.title }}</span><span class="block text-muted">Closed {{ day(r.closedAt!) }}, {{ by(r) }}</span></button>
          </li>
        </ul>
      </section>

      <details v-if="data.over.length" class="text-sm">
        <summary class="cursor-pointer text-muted">Over ({{ data.over.length }})</summary>
        <ul class="mt-2 divide-y divide-default rounded-lg border border-default">
          <li v-for="r in data.over" :key="r.id" :data-corrective="r.number" :data-step="r.step"><button type="button" class="block w-full p-3 text-left hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary" @click="open(r.number)"><span class="font-mono">#{{ r.number }}</span> · {{ r.title }} <span class="text-muted">· {{ CORRECTIVE_STEPS[r.step].label.toLowerCase() }}</span></button></li>
        </ul>
      </details>

      <details class="text-sm">
        <summary class="cursor-pointer text-muted">What opens one, and how long each step may take</summary>
        <div class="mt-2 space-y-3">
          <dl class="space-y-1"><div v-for="(k, key) in CORRECTIVE_KINDS" :key="key"><dt class="inline font-medium">{{ k.label }}:</dt> <dd class="inline text-muted">{{ k.opens }}{{ key === 'incident' ? ' The trip-day log isn\'t built yet, so nothing opens one of these.' : '' }}</dd></div></dl>
          <p class="text-muted">Contain it in {{ data.clocks.containHours }} hours, find the cause in {{ data.clocks.causeDays }} days, close it in {{ data.clocks.closeDays }}. It is looked at again {{ data.clocks.heldAfterDays }} days after it closed. These are R37's limits: change them in <NuxtLink :to="`/admin/${route.params.tenant_slug}/system/rules`" class="text-primary underline">Rules</NuxtLink>.</p>
        </div>
      </details>
      <AdminRuleSettings group="corrective-actions" @saved="refresh()" />
      <CorrectiveActionOwners @saved="refresh()" />
    </template>

    <CorrectiveActionSheet v-if="opened" :key="`${opened.id} ${opened.updatedAt}`" :record="opened" :others="others" @close="open(null)" @saved="refresh()" @open="open" />
    <UModal :open="!!review" title="What do they have in common?" :description="review ? CORRECTIVE_CAUSES[review.cause] : ''" @update:open="(v: boolean) => { if (!v) review = null }">
      <template #body>
        <UFormField label="What you found, and what you changed" help="Kept with it. The count for this cause starts again."><UTextarea v-model="words" class="w-full" :rows="4" maxlength="1000" /></UFormField>
        <p v-if="problem" class="mt-2 text-sm text-error" role="alert">{{ problem }}</p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2"><UButton label="Not yet" color="neutral" variant="ghost" @click="review = null" /><UButton label="Done" :loading="busy" :disabled="words.trim().length < 10" @click="reviewed" /></div>
      </template>
    </UModal>
  </div>
</template>
