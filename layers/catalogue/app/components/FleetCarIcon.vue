<script setup lang="ts">
/** A vehicle side on, for the yard and the form (#1118): solid when it can go, a dotted outline when it can't. Said in words beside it, so it is decoration */
import { VEHICLE_SHAPES } from '../../shared/utils/vehicleShapes'
import type { VehicleKind } from '../../shared/utils/vehicles'

const props = withDefaults(defineProps<{ kind: VehicleKind, goes?: boolean, height?: number }>(), { goes: true, height: 26 })
const s = computed(() => VEHICLE_SHAPES[props.kind])
</script>

<template>
  <svg class="shrink-0" :class="goes ? 'text-primary' : 'text-muted'" :width="s.w * height / 28" :height="s.h * height / 28" :viewBox="`0 0 ${s.w} ${s.h}`" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true">
    <path :d="s.body" :fill="goes ? 'currentColor' : 'none'" stroke-width="1.6" :stroke-dasharray="goes ? undefined : '3 2.5'" />
    <path v-for="w in s.windows" :key="w" :d="w" :fill="goes ? 'var(--ui-bg)' : 'none'" :stroke="goes ? 'none' : 'currentColor'" />
    <circle v-for="[x, y, r] in s.wheels" :key="x" :cx="x" :cy="y" :r="r" :fill="goes ? 'var(--ui-text-highlighted)' : 'var(--ui-bg)'" :stroke="goes ? 'var(--ui-bg)' : 'currentColor'" stroke-width="1.6" />
  </svg>
</template>
