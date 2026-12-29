<script setup lang="ts">
/** How far an experience has come (#1109) */
import { ATLAS_STAGE_WORDS, type AtlasStage } from '../../shared/utils/atlas'

defineProps<{ stage: AtlasStage, off?: boolean }>()
const COLOURS = { heard: 'neutral', located: 'info', verified: 'info', tried: 'primary', bookable: 'success' } as const
</script>

<template>
  <span class="inline-flex flex-wrap gap-1"><UBadge :label="ATLAS_STAGE_WORDS[stage]" :color="COLOURS[stage]" variant="subtle" /><UBadge v-if="off" label="Not to be sold" color="neutral" variant="outline" /></span>
</template>
