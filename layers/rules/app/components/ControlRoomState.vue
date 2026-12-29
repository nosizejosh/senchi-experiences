<script setup lang="ts">
/** A colour in the control room, always with its icon and its word (#1088) */
import { CONTROL_STATES, type ControlState } from '../../shared/utils/controlRoom'

const props = defineProps<{ state: ControlState, bare?: boolean }>()
const LOOK = {
  red: { color: 'error', icon: 'i-lucide-octagon-alert', text: 'text-error' },
  amber: { color: 'warning', icon: 'i-lucide-triangle-alert', text: 'text-warning' },
  green: { color: 'success', icon: 'i-lucide-circle-check', text: 'text-success' },
  watch: { color: 'neutral', icon: 'i-lucide-eye', text: 'text-muted' },
  none: { color: 'neutral', icon: 'i-lucide-circle-dashed', text: 'text-muted' }
} as const
const look = computed(() => LOOK[props.state])
</script>

<template>
  <span v-if="bare" class="relative inline-flex shrink-0"><UIcon :name="look.icon" class="size-4" :class="look.text" /><span class="sr-only">{{ CONTROL_STATES[state].label }}</span></span>
  <UBadge v-else :label="CONTROL_STATES[state].label" :icon="look.icon" :color="look.color" variant="subtle" class="shrink-0" />
</template>
