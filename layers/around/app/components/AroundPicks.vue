<script setup lang="ts">
/** What you're up for, as chips: up to the setting's number, the rest wait until one is let go (#935) */
import { UPS } from '../../shared/utils/around'

const props = defineProps<{ most: number }>()
const ups = defineModel<string[]>({ required: true })
const full = computed(() => ups.value.length >= props.most)
const boxes = ref<HTMLInputElement[]>([])
defineExpose({ focus: () => boxes.value[0]?.focus() })
</script>

<template>
  <fieldset>
    <legend class="text-lg font-extrabold">What are you up for?</legend>
    <p class="text-sm">Pick up to {{ most }}.</p>
    <div class="mt-2 flex flex-wrap gap-2">
      <label v-for="u in UPS" :key="u.key" class="chip" :class="{ 'is-on': ups.includes(u.key), 'is-off': full && !ups.includes(u.key) }"><input ref="boxes" v-model="ups" type="checkbox" :value="u.key" class="sr-only" :disabled="full && !ups.includes(u.key)">{{ u.label }}</label>
    </div>
  </fieldset>
</template>

<style scoped>
.chip { display: flex; align-items: center; min-height: 48px; padding: 0 1.125rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-weight: 700; cursor: pointer; }
.chip.is-on { border-color: var(--ds-lagoon-deep); background: var(--ds-lagoon-deep); color: #fff; }
.chip.is-off { border-color: var(--ds-line); color: var(--ds-ink-muted); cursor: default; }
.chip:has(input:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
