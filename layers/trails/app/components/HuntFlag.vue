<script setup lang="ts">
/** A team's flag (#934): its colour and its number, so nobody has to tell colours apart */
defineProps<{ idx: number, small?: boolean }>()
</script>

<template><span class="flag" :class="[`is-${idx}`, { 'is-small': small }]" :data-n="idx + 1" aria-hidden="true" /></template>

<style scoped>
.flag::before { content: attr(data-n); }
.flag { display: inline-grid; flex: none; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: 50%; font-size: 0.9375rem; font-weight: 800; background: var(--ds-lagoon-deep); color: #fff; }
.flag.is-small { width: 1.375rem; height: 1.375rem; font-size: 0.6875rem; }
.is-0 { background: var(--ds-sun); color: var(--ds-ink); }
.is-1 { background: var(--ds-lagoon-deep); }
.is-2 { background: var(--ds-hibiscus-deep); }
.is-3 { background: var(--ds-ink); }
.is-4 { background: var(--ds-mango); color: var(--ds-ink); }
.is-5 { background: var(--ds-focus); }
</style>
