<script setup lang="ts">
/**
 * The vehicles for a ride on the plan (#1083, D419): each with its price for
 * everyone, worked out by the server. Guest page: no Nuxt UI; loaded only
 * with a ride that has more than one.
 */
defineProps<{ choices: Array<{ product: string, words: string, amountPesewas: number | null, why: string | null }>, current: string }>()
defineEmits<{ pick: [product: string] }>()
const id = useId()
</script>

<template>
  <fieldset class="vp">
    <legend>Choose how you travel</legend>
    <label v-for="c in choices" :key="c.product" :class="{ 'is-on': c.product === current, 'is-off': c.why }">
      <input type="radio" :name="id" :checked="c.product === current" :disabled="!!c.why" @change="$emit('pick', c.product)">
      <span><b>{{ c.words }}</b><small v-if="c.why">{{ c.why }}</small></span>
      <b v-if="c.amountPesewas != null">{{ formatCedis(c.amountPesewas) }}</b>
    </label>
  </fieldset>
</template>

<style scoped>
.vp { position: relative; z-index: 1; min-width: 0; font-size: 0.875rem; }
legend { font-size: 0.8125rem; color: var(--ds-ink-muted); }
label { display: flex; align-items: center; gap: 0.625rem; min-height: 2.75rem; margin-top: 0.375rem; padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 0.75rem; background: var(--ds-surface-raised); color: var(--ds-ink); cursor: pointer; }
label span { flex: 1; min-width: 0; }
small { display: block; font-size: 0.8125rem; }
input { flex: none; width: 1.125rem; height: 1.125rem; accent-color: var(--theme-accent); }
.is-on { box-shadow: inset 0 0 0 1px var(--theme-accent); border-color: var(--theme-accent); }
.is-off { border-style: dashed; color: var(--ds-ink-muted); cursor: default; }
label:focus-within { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
</style>
