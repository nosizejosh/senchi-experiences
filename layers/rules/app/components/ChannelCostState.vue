<script setup lang="ts">
/** Where a campaign, or a product on a channel, stands against its limit (#1097), in words as well as colour */
import type { CostState } from '../../shared/measures/channelCost'

defineProps<{ state: CostState }>()
const WORDS: Record<CostState, { label: string, color: 'error' | 'success' | 'warning' | 'neutral' }> = {
  over: { label: 'Over its limit', color: 'error' },
  inside: { label: 'Inside its limit', color: 'success' },
  unknown: { label: 'Can\'t say yet', color: 'warning' },
  idle: { label: 'Nothing spent', color: 'neutral' }
}
</script>

<template>
  <UBadge :label="WORDS[state].label" :color="WORDS[state].color" variant="subtle" :data-state="state" />
</template>
