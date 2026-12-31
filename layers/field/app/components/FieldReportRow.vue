<script setup lang="ts">
/** One report on the desk (#1108): what, from whom, its clock, and what can be done about it */
import { reportClockWords, REPORT_KINDS, REPORT_URGENCY, type DeskReport } from '../../shared/utils/fieldReports'
import { timeWords } from '../../shared/utils/checkIns'

const props = defineProps<{ report: DeskReport, now: Date, sysAdmin: boolean, busy: string | null, /** The one a message opened */ here: boolean }>()
defineEmits<{ take: [], close: [], issue: [] }>()
const clock = computed(() => reportClockWords(props.report, props.now))
const safety = computed(() => props.report.kind === 'safety')
</script>

<template>
  <article :id="`report-${report.id}`" class="flex flex-col gap-3 rounded-xl border p-4" :class="!report.closedAt && safety ? 'border-2 border-error' : here ? 'border-2 border-primary' : 'border-default'">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 class="font-semibold text-highlighted">{{ REPORT_KINDS[report.kind].label }}<template v-if="!safety"> · {{ REPORT_URGENCY[report.urgency].toLowerCase() }}</template></h3>
        <p class="text-sm text-muted">{{ report.scout }}, {{ timeWords(report.at, now) }}<template v-if="timeWords(report.at, now) !== timeWords(report.arrivedAt, now)">, reached us {{ timeWords(report.arrivedAt, now) }}</template></p>
      </div>
      <span class="text-sm font-medium" :class="clock.late ? 'text-error' : 'text-muted'">{{ clock.words }}</span>
    </div>
    <p v-if="report.note" class="whitespace-pre-line break-words">{{ report.note }}</p>
    <p v-else class="text-sm text-muted">{{ report.cleared ? 'What was written was deleted, its time being up.' : safety && !report.closedAt ? 'Nothing written: ring them.' : 'Nothing written.' }}</p>
    <a v-if="report.photo === 'here'" :href="`/api/trip-days/field/reports/${report.id}/photo`" target="_blank" rel="noopener" class="w-fit"><img :src="`/api/trip-days/field/reports/${report.id}/photo`" :alt="`Photo from ${report.scout}`" loading="lazy" class="max-h-56 rounded-md bg-muted object-contain"></a>
    <p v-else-if="report.photo === 'coming' && !report.closedAt" class="text-sm text-muted">There is a photo, still on their phone.</p>
    <div v-if="!report.closedAt || report.where || report.kind === 'site'" class="flex flex-wrap gap-2">
      <UButton v-if="!report.answeredAt" size="lg" icon="i-lucide-hand" label="I've got it" :loading="busy === `take-${report.id}`" @click="$emit('take')" />
      <UButton v-if="report.ring && !report.closedAt" icon="i-lucide-phone" :label="`Ring ${report.ring}`" color="neutral" variant="outline" :to="`tel:${report.ring}`" external />
      <UButton v-else-if="report.email && !report.closedAt" icon="i-lucide-mail" :label="report.email" color="neutral" variant="outline" :to="`mailto:${report.email}`" external />
      <UButton v-if="report.where" icon="i-lucide-map-pin" label="Where they were" color="neutral" variant="outline" :to="`https://www.google.com/maps/search/?api=1&query=${report.where.lat},${report.where.lng}`" target="_blank" />
      <UButton v-if="report.kind === 'site' && sysAdmin && !report.issue && !report.cleared" icon="i-lucide-github" label="Open an issue" color="neutral" variant="outline" @click="$emit('issue')" />
      <UButton v-if="!report.closedAt" icon="i-lucide-check" label="Close it" color="neutral" variant="outline" @click="$emit('close')" />
    </div>
    <p v-if="(report.answeredBy && !report.closedAt) || report.issue" class="text-sm text-muted">
      <template v-if="report.answeredBy && !report.closedAt">{{ report.answeredBy }} has it.</template> <template v-if="report.issue">Issue #{{ report.issue }}.</template>
    </p>
    <p v-if="report.closedAt" class="text-sm text-muted">Closed by {{ report.closedBy }}, {{ timeWords(report.closedAt, now) }}<template v-if="report.closeNote">: <span class="whitespace-pre-line text-default">{{ report.closeNote }}</span></template></p>
  </article>
</template>
