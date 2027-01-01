<script setup lang="ts">
/** A vehicle side on, for the yard and the form (#1118): solid when it can go, a dotted outline when it can't. Said in words beside it, so it is decoration */
import type { VehicleKind } from '../../shared/utils/vehicles'

const props = withDefaults(defineProps<{ kind: VehicleKind, goes?: boolean, height?: number }>(), { goes: true, height: 26 })
const SHAPES: Record<VehicleKind, { w: number, h: number, body: string, windows: string[], wheels: [number, number, number][] }> = {
  car: { w: 66, h: 28, body: 'M3 21v-5c0-2.5 1.5-4 4-4.5l8-1.5c5-5.5 9-7.5 15-7.5h6c6 0 10 2.5 15 7.5l8 1.5c2.8.6 4 2 4 4.5v5z', windows: ['M19 10.5c3.500-3.500 6.500-5 10.500-5h1v5z', 'M33.500 5.500h2c4 0 7.500 1.500 11 5h-13z'], wheels: [[16, 21, 4.6], [50, 21, 4.6]] },
  big_car: { w: 70, h: 32, body: 'M3 25V14.500c0-2 1-3 3-3.500l7-1.500 5-6c.8-1 1.800-1.500 3-1.500h29c1.500 0 2.600.6 3.400 1.800l4.200 6.200 6 1.500c2.400.6 3.400 2 3.400 4.500v9z', windows: ['M17.500 10.500l4-5h8v5z', 'M32.500 5.500h9v5h-9z', 'M44.500 5.500h5l3.500 5h-8.500z'], wheels: [[17, 25, 5.2], [53, 25, 5.2]] },
  minibus: { w: 80, h: 36, body: 'M3 29V8c0-3.500 1.800-5.500 5.500-5.500h50c3 0 5 1 6.800 3.500l7.200 10c2.800.8 4.500 2.500 4.500 5.500V29z', windows: ['M8 7.500h12v8H8z', 'M23 7.500h12v8H23z', 'M38 7.500h12v8H38z', 'M53 7.500h5.500c1.500 0 2.500.5 3.300 1.700l4.300 6.300H53z'], wheels: [[18, 29, 5], [62, 29, 5]] },
  bus: { w: 112, h: 38, body: 'M3 31V7.500C3 4 5 2.500 8 2.500h94c4 0 6 2 6.500 5.500l1.500 12v11z', windows: [...Array.from({ length: 6 }, (_, i) => `M${8 + i * 15} 7.500h12v9H${8 + i * 15}z`), 'M98 7.500h4.500l1.500 9h-6z'], wheels: [[22, 31, 5.2], [90, 31, 5.2]] }
}
const s = computed(() => SHAPES[props.kind])
</script>

<template>
  <svg class="shrink-0" :class="goes ? 'text-primary' : 'text-muted'" :width="s.w * height / 28" :height="s.h * height / 28" :viewBox="`0 0 ${s.w} ${s.h}`" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true">
    <path :d="s.body" :fill="goes ? 'currentColor' : 'none'" stroke-width="1.6" :stroke-dasharray="goes ? undefined : '3 2.5'" />
    <path v-for="w in s.windows" :key="w" :d="w" :fill="goes ? 'var(--ui-bg)' : 'none'" :stroke="goes ? 'none' : 'currentColor'" />
    <circle v-for="[x, y, r] in s.wheels" :key="x" :cx="x" :cy="y" :r="r" :fill="goes ? 'var(--ui-text-highlighted)' : 'var(--ui-bg)'" :stroke="goes ? 'var(--ui-bg)' : 'currentColor'" stroke-width="1.6" />
  </svg>
</template>
