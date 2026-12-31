<script setup lang="ts">
/** Standing far from where the open data had it (#1306): either it is wrong, or this is another place. They can still save it */
import { distanceMetres, farWords } from '../../../booking/shared/utils/liveDay'
import type { Pin } from '../../shared/utils/scouts'

const props = defineProps<{ pin: Pin | null, start: Pin, most?: number }>()
const metres = computed(() => props.pin ? distanceMetres(props.pin, props.start) : 0)
</script>

<template>
  <p v-if="metres > (most ?? 500)" class="problem" role="status">You are {{ farWords(metres) }} from where the list has it. Is this the same place? If it is, save it: your pin is the one we keep.</p>
</template>
