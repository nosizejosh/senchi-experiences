<script setup lang="ts">
/** The week's reports in groups (#1328, D540): the Supply desk's draft, with the reports themselves. Sys-admins only */
import { REPORT_KINDS } from '../../shared/utils/fieldReports'
import type { SortedReport, SortShown } from '../../shared/utils/fieldReportGroups'
import { timeWords } from '../../shared/utils/checkIns'

const props = defineProps<{ on: boolean, last: SortShown | null, now: Date, busy: string | null }>()
defineEmits<{ sort: [], read: [] }>()
const day = (iso: string, back = 0) => new Date(Date.parse(iso) - back).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
/** To midnight is to the day before it */
const days = computed(() => props.last ? `${day(props.last.from)} to ${day(props.last.to, 1)}` : '')
const open = ref(false)
const shut = computed(() => !!props.last?.read && !open.value)
const line = (r: SortedReport) => r.note?.replace(/\s+/g, ' ').slice(0, 140) ?? 'Nothing written.'
/** One closed long ago is no longer on this page */
const go = (r: SortedReport) => document.getElementById(`report-${r.id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
const extra = computed(() => props.last ? [{ about: props.last.why ? 'Not sorted' : 'Left out by the desk', note: '', reports: props.last.left }, { about: 'Not read by AI', note: 'About a guest or safety, with nothing written, or from before this was switched on.', reports: props.last.unread }].filter(g => g.reports.length) : [])
/** The desk's groups, then what it put nowhere */
const cards = computed(() => [...(props.last?.groups ?? []).map(g => ({ ...g, note: '' })), ...extra.value])
</script>

<template>
  <section class="flex flex-col gap-3" aria-labelledby="h-sorted">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h2 id="h-sorted" class="font-semibold text-highlighted">What came up this week</h2>
        <p class="text-sm text-muted"><template v-if="last">{{ days }}. The Supply desk (AI) put these together: a draft, so read the reports.</template><template v-else>Sorted each Monday by the Supply desk (AI), or when you press the button.</template></p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton v-if="on" icon="i-lucide-layers" :label="last ? 'Sort again' : 'Sort the last 7 days'" color="neutral" variant="outline" :loading="busy === 'sort'" @click="$emit('sort')" />
        <UButton v-if="last && !last.read" icon="i-lucide-check" label="I've read it" color="neutral" variant="outline" :loading="busy === 'read'" @click="$emit('read')" />
      </div>
    </div>
    <p v-if="last?.read" class="text-sm text-muted">
      Read by {{ last.read.by }}, {{ timeWords(last.read.at, now) }}. <UButton :label="open ? 'Hide it' : 'Show it'" color="neutral" variant="link" class="p-0 underline" :aria-expanded="open" @click="open = !open" />
    </p>
    <template v-if="last && !shut">
      <UAlert v-if="last.why" color="neutral" variant="subtle" :title="last.why" />
      <article v-for="(g, i) in cards" :key="i" class="flex flex-col gap-2 rounded-xl border border-default p-4">
        <h3 class="font-semibold text-highlighted">{{ g.about }} <span class="font-normal text-muted">({{ g.reports.length }})</span></h3>
        <p v-if="g.note" class="text-sm text-muted">{{ g.note }}</p>
        <ul class="flex flex-col gap-2">
          <li v-for="r in g.reports" :key="r.id" class="text-sm">
            <button type="button" class="text-left underline underline-offset-2" @click="go(r)">{{ REPORT_KINDS[r.kind].label }}, {{ timeWords(r.at, now) }}{{ r.closed ? ', closed' : '' }}</button>
            <p class="break-words text-muted">{{ line(r) }}</p>
            <p v-if="r.steering" class="text-warning">It has words written to steer an AI. Read it yourself.</p>
          </li>
        </ul>
      </article>
    </template>
  </section>
</template>
