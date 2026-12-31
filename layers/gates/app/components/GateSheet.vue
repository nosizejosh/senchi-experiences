<script setup lang="ts">
/** The way to a gate over a booking (#1307): the same guide the link opens, from what the page already has, so it works with no signal and after they have gone off sale */
import type { GateView } from '../../shared/utils/gate'

const props = defineProps<{ gate: GateView, /** Its public link, while there is one */ link: string | null }>()
const emit = defineEmits<{ close: [] }>()
const url = computed(() => props.link ? `${location.origin}${props.link}` : null)
</script>

<template>
  <SlideSheet labelledby="gate-sheet-h" @close="emit('close')">
    <template #top><h2 id="gate-sheet-h" class="text-lg font-extrabold">{{ gate.name ? `The gate at ${gate.name}` : 'The gate' }}</h2></template>
    <GateGuide :gate="gate" :level="2" :share="url" />
  </SlideSheet>
</template>
