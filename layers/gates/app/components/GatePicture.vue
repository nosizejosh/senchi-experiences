<script setup lang="ts">
/** The gate itself, filling whatever box it is in: its photo, kept on where the gate is, or a drawing of a gate when there is none. The box keeps its size, so nothing moves when the photo arrives */
import { gateLook, type GateView } from '../../shared/utils/gate'

const props = defineProps<{ gate: GateView, eager?: boolean, /** The whole picture, for a bigger box */ large?: boolean }>()
const spot = computed(() => props.gate.photo?.spot ? `${props.gate.photo.spot.x}% ${props.gate.photo.spot.y}%` : undefined)
const alt = computed(() => ['The gate', gateLook(props.gate)].filter(Boolean).join('. '))
</script>

<template>
  <img v-if="gate.photo" :src="large ? gate.photo.large : gate.photo.small" :alt="alt" width="750" height="750" :loading="eager ? 'eager' : 'lazy'" :fetchpriority="eager ? 'high' : undefined" decoding="async" class="gp" :style="{ objectPosition: spot }">
  <span v-else class="gp-none" role="img" aria-label="No photo of the gate yet">
    <svg viewBox="-10 0 120 78" aria-hidden="true"><path d="M-6 66h112" stroke="#a8582f" stroke-width="6" /><path d="M-6 26h26v38H-6zM80 26h26v38H80z" fill="#efdfc4" /><path d="M-6 24h26v5H-6zM80 24h26v5H80zM14 8h15v6H14zM71 8h15v6H71z" fill="#c9b18b" /><path d="M26 20h23v44H26zM51 20h23v44H51z" fill="#7d8789" /><path d="M31 25v18M37.5 25v18M44 25v18M56 25v18M62.5 25v18M69 25v18" stroke="#dce4e3" stroke-width="2.5" /><path d="M17 12h9v53h-9zM74 12h9v53h-9z" fill="#f8eedb" /></svg>
  </span>
</template>

<style scoped>
.gp { display: block; width: 100%; height: 100%; object-fit: cover; }
.gp-none { display: grid; place-items: center; width: 100%; height: 100%; background: var(--ds-calm); }
.gp-none svg { width: 78%; }
</style>
