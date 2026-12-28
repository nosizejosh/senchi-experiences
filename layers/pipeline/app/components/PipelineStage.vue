<script setup lang="ts">
/** The stage as a list to choose from, on every card, row and page (#1095): works by thumb and by keyboard, with nothing to drag */
import { LEAD_STAGE_WORDS, LEAD_STAGES, type LeadStage } from '../../shared/utils/pipeline'

defineProps<{ stage: LeadStage, name: string, busy?: boolean }>()
const emit = defineEmits<{ move: [stage: LeadStage] }>()
const items = LEAD_STAGES.map(s => ({ value: s, label: LEAD_STAGE_WORDS[s] }))
</script>

<template>
  <USelect :model-value="stage" :items="items" :disabled="busy" :aria-label="`Stage of ${name}`" class="w-full" @update:model-value="v => { if (v !== stage) emit('move', v as LeadStage) }" />
</template>
