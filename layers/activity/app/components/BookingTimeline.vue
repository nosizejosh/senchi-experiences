<script setup lang="ts">
/**
 * A booking's history as one line (#990, D402; the "Activity" row of the
 * canvas, A): newest first by day, filtered by what it is about, and the
 * payment, notice, job and request behind a line when it is opened. The slot
 * is for what goes under it (staff's note).
 */
import type { ActivityKind } from '../../shared/utils/activity'
import { ACTIVITY_KIND_WORDS, activityWords, activityByDay, timelineAmount, timelineDetails, type TimelineEntry } from '../../shared/utils/activityWords'
import { STATUS_LABEL, staffCedis } from '../../../booking/shared/utils/staff'

const props = defineProps<{ entries: TimelineEntry[] }>()

const only = ref<ActivityKind | 'note' | null>(null)
const kinds = computed(() => (Object.keys(ACTIVITY_KIND_WORDS) as Array<ActivityKind | 'note'>)
  .map(k => ({ kind: k, label: ACTIVITY_KIND_WORDS[k].label, n: props.entries.filter(e => e.kind === k).length })).filter(k => k.n > 0))
// A filter whose last line went (after a reload) never leaves an empty history
const shown = computed(() => {
  const some = only.value ? props.entries.filter(e => e.kind === only.value) : props.entries
  return activityByDay(some.length ? some : props.entries)
})

const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: day.slice(0, 4) === new Date().toISOString().slice(0, 4) ? undefined : 'numeric', timeZone: 'Africa/Accra' })
const words = (e: TimelineEntry) => activityWords(e.action, STATUS_LABEL)
// The payment's reference is under What it belongs to, and the badge says a message was held: neither is said twice
const details = (e: TimelineEntry) => {
  const { reference, error, ...rest } = e.details ?? {}
  return timelineDetails({ ...rest, ...(reference && reference !== e.keys?.payment ? { reference } : {}), ...(error && e.outcome !== 'held' ? { error } : {}) }, { cedis: staffCedis, status: STATUS_LABEL })
}
const OUTCOME: Partial<Record<TimelineEntry['outcome'], { label: string, color: 'error' | 'warning' | 'neutral' }>> = { failure: { label: 'Failed', color: 'error' }, pending: { label: 'On its way', color: 'warning' }, held: { label: 'Held, not sent', color: 'neutral' } }
const keysOf = (e: TimelineEntry) => e.keys
  ? [['Payment', e.keys.payment], ['Paystack notice', e.keys.notice], ['Job', e.keys.job], ['Job run', e.keys.run], ['Request', e.keys.request]].filter((k): k is [string, string] => !!k[1])
  : []
const TINT: Record<ActivityKind | 'note', string> = {
  booking: 'bg-elevated text-default', money: 'bg-success/10 text-success', partner: 'bg-info/10 text-info', message: 'bg-info/10 text-info', product: 'bg-elevated text-default',
  settings: 'bg-elevated text-default', team: 'bg-warning/10 text-warning', access: 'bg-error/10 text-error', system: 'bg-elevated text-default', note: 'bg-warning/10 text-warning'
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="font-semibold text-highlighted">History</h2>
        <span class="text-sm text-muted">Newest first, Accra time</span>
      </div>
    </template>

    <div v-if="kinds.length > 1" class="mb-2 flex flex-wrap gap-2" role="group" aria-label="Show">
      <UButton size="sm" class="min-h-9" :variant="only ? 'outline' : 'solid'" :color="only ? 'neutral' : 'primary'" :aria-pressed="!only" :label="`All ${entries.length}`" @click="only = null" />
      <UButton v-for="k in kinds" :key="k.kind" size="sm" class="min-h-9" :variant="only === k.kind ? 'solid' : 'outline'" :color="only === k.kind ? 'primary' : 'neutral'" :aria-pressed="only === k.kind" :label="`${k.label} ${k.n}`" @click="only = only === k.kind ? null : k.kind" />
    </div>

    <p v-if="!entries.length" class="text-sm text-muted">Nothing recorded yet.</p>
    <section v-for="d in shown" :key="d.day" data-timeline-day>
      <h3 class="pt-4 pb-1 text-sm font-semibold text-highlighted">{{ dayWords(d.day) }}</h3>
      <ol class="divide-y divide-default border-t border-default text-sm">
        <li v-for="(e, i) in d.entries" :key="`${e.at}-${e.action}-${i}`" class="flex gap-3 py-2.5" :data-kind="e.kind" :data-action="e.action">
          <time class="w-10 shrink-0 pt-1 text-muted tabular-nums" :datetime="e.at">{{ e.at.slice(11, 16) }}</time>
          <span class="grid size-7 shrink-0 place-items-center rounded-full" :class="TINT[e.kind]"><UIcon :name="ACTIVITY_KIND_WORDS[e.kind].icon" class="size-4" :aria-label="ACTIVITY_KIND_WORDS[e.kind].label" /></span>
          <div class="min-w-0 flex-1">
            <div class="flex items-start justify-between gap-3">
              <p class="flex min-w-0 flex-wrap items-center gap-x-2">
                <span class="font-medium text-highlighted">{{ words(e) }}</span>
                <span v-if="e.by" class="text-muted">by {{ e.by }}</span>
                <UBadge v-if="OUTCOME[e.outcome]" size="sm" variant="subtle" :color="OUTCOME[e.outcome]!.color">{{ OUTCOME[e.outcome]!.label }}</UBadge>
              </p>
              <span v-if="timelineAmount(e.details) != null" class="shrink-0 font-medium tabular-nums">{{ staffCedis(timelineAmount(e.details)) }}</span>
            </div>
            <p v-if="e.note" class="whitespace-pre-line break-words">{{ e.note }}</p>
            <p v-if="details(e)" class="break-words text-muted">{{ details(e) }}</p>
            <details v-if="keysOf(e).length" class="mt-0.5">
              <summary class="w-fit cursor-pointer py-1 text-xs text-muted hover:text-default">What it belongs to</summary>
              <dl class="mt-1 space-y-1 rounded-md bg-muted px-3 py-2 text-xs">
                <div v-for="[k, v] in keysOf(e)" :key="k" class="sm:flex sm:gap-3">
                  <dt class="shrink-0 text-muted sm:w-28">{{ k }}</dt>
                  <dd class="break-all tabular-nums">{{ v }}</dd>
                </div>
              </dl>
            </details>
          </div>
        </li>
      </ol>
    </section>
    <slot />
  </UCard>
</template>
