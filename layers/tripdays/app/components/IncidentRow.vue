<script setup lang="ts">
/** One incident in a list (#1113): what, where, and how long it waited */
import { FAULT_WORDS, TROUBLE_WORDS } from '../../shared/utils/runbooks'
import { responseWords, type IncidentLine } from '../../shared/utils/incidentView'
import { boardDay } from '../../shared/utils/tripBoard'

const props = defineProps<{ incident: IncidentLine, within: number }>()
const route = useRoute()
const now = useNow({ interval: 20_000 })
const answer = computed(() => responseWords(props.incident, props.within, now.value))
</script>

<template>
  <NuxtLink :to="`/admin/${route.params.tenant_slug}/trip-days/incidents/${incident.id}`" class="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 hover:bg-elevated" :class="incident.closedAt ? 'border-default' : 'border-2 border-error'">
    <span class="min-w-0">
      <b class="block break-words text-highlighted">{{ TROUBLE_WORDS[incident.kind].label }}: {{ incident.stop }}</b>
      <span class="text-sm text-muted">{{ incident.code }} · {{ boardDay(incident.onDate) }}{{ incident.time ? `, ${incident.time}` : '' }}{{ incident.partner ? ` · ${incident.partner}` : '' }}</span>
    </span>
    <span class="text-sm font-medium" :class="!incident.answeredAt ? 'text-error' : answer.late ? 'text-warning' : 'text-muted'">{{ answer.words }}<template v-if="incident.fault"> · {{ FAULT_WORDS[incident.fault] }}</template></span>
  </NuxtLink>
</template>
