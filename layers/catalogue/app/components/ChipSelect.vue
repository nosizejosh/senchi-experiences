<script setup lang="ts" generic="T extends string">
/**
 * A filter as one chip (#1270, D470): the phone's own list opens over it, so
 * there is nothing to load and nothing new to learn. The list is a real
 * <select> laid over the chip, at 16 px so an iPhone doesn't zoom in.
 */
const props = defineProps<{ label: string, options: Array<{ value: T, label: string, /** The chip's words when they are shorter than the list's */ chip?: string }>, isOn?: boolean }>()
const chosen = defineModel<T>({ required: true })
const words = computed(() => { const o = props.options.find(o => o.value === chosen.value); return o?.chip ?? o?.label ?? props.label })
</script>

<template>
  <span class="chip" :class="{ 'is-on': isOn }">
    <span aria-hidden="true">{{ words }}</span>
    <select v-model="chosen" :aria-label="label">
      <option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>
  </span>
</template>

<style scoped>
.chip { position: relative; display: inline-flex; flex: none; align-items: center; min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; white-space: nowrap; }
.chip.is-on { border-color: var(--ds-ink); background: var(--ds-surface-tint); }
.chip:focus-within { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.chip select { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; appearance: none; font-size: 1rem; }
</style>
