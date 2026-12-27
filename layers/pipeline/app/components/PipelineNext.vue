<script setup lang="ts">
/** A lead's next step and its day, late in red (#1095). An open lead without one says so: that is what R13 counts */
import { nextState, type LeadStage } from '../../shared/utils/pipeline'

const props = defineProps<{ lead: { stage: LeadStage, nextStep: string | null, nextOn: string | null }, today: string, soonDays: number }>()
const state = computed(() => nextState(props.lead, props.today, props.soonDays))
const day = computed(() => props.lead.nextOn ? formatDate(new Date(`${props.lead.nextOn}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', ...(props.lead.nextOn.slice(0, 4) === props.today.slice(0, 4) ? {} : { year: 'numeric' as const }), timeZone: 'UTC' }) : '')
</script>

<template>
  <span class="block text-sm">
    <span v-if="lead.nextStep" class="block break-words" :class="state === 'over' ? 'text-muted' : 'text-default'">{{ lead.nextStep }}</span>
    <span v-if="state === 'none'" class="font-medium text-warning">{{ lead.nextStep ? 'No day set' : 'No next step' }}</span>
    <span v-else-if="lead.nextOn" class="tabular-nums" :class="state === 'late' ? 'font-medium text-error' : state === 'soon' ? 'font-medium text-highlighted' : 'text-muted'">{{ state === 'late' ? `Late: ${day}` : day }}</span>
  </span>
</template>
