<script setup lang="ts">
/** A treasure's mark (#128): sealed, here to open, or found. Decorative: the words beside it say which */
defineProps<{ state: 'sealed' | 'open' | 'found' }>()
</script>

<template>
  <span class="gem" :class="`is-${state}`" aria-hidden="true">
    <svg v-if="state === 'found'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
    <svg v-else-if="state === 'open'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M6 4h12l3 5-9 11L3 9z" /><path d="M3 9h18" /></svg>
    <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
  </span>
</template>

<style scoped>
.gem { display: grid; place-items: center; width: 2.5rem; height: 2.5rem; flex: none; border-radius: 999px; background: var(--ds-sun); color: #222; }
.gem svg { width: 50%; height: 50%; }
.is-sealed { background: #fff; color: #5a5a5a; border: 2px dashed #8c8c8c; }
.is-found { background: var(--ds-lagoon-deep); color: #fff; }
</style>
