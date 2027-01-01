<script setup lang="ts">
/** The car on a road, in its own paint (#1123): for a guest's page, so no Nuxt UI. What it shows is said in words beside it */
import { VEHICLE_SHAPES } from '../../../catalogue/shared/utils/vehicleShapes'
import type { VehicleKind } from '../../../catalogue/shared/utils/vehicles'
import { paintOf } from '../../shared/utils/rideCar'

const props = defineProps<{ kind: VehicleKind, colour: string }>()
const s = computed(() => VEHICLE_SHAPES[props.kind])
</script>

<template>
  <div class="road">
    <svg :viewBox="`-1 -1 ${s.w + 2} ${s.h + 2}`" :style="{ width: `${Math.min(13, s.w * 0.16)}rem` }" fill="none" stroke="#3a4247" stroke-linejoin="round" aria-hidden="true">
      <path :d="s.body" :fill="paintOf(colour)" stroke-width="1.2" />
      <path v-for="w in s.windows" :key="w" :d="w" fill="#5c7280" stroke="none" />
      <circle v-for="[x, y, r] in s.wheels" :key="x" :cx="x" :cy="y" :r="r" fill="#2b2f32" stroke="#dfe4e6" stroke-width="1.4" />
    </svg>
  </div>
</template>

<style scoped>
.road { display: flex; align-items: flex-end; justify-content: center; padding: 1.5rem 1rem 0; background: linear-gradient(#dcecf3 0 calc(100% - 0.75rem), #6d757a calc(100% - 0.75rem) 100%); }
svg { display: block; height: auto; margin-bottom: 0.25rem; }
</style>
