<script setup lang="ts">
/** The header's heart (#229): to the Saved page, with how many things are saved */
const saved = useSaved()
</script>

<template>
  <NuxtLink to="/saved" class="saved-link" :aria-label="saved.total.value ? `Saved, ${saved.total.value} ${saved.total.value === 1 ? 'thing' : 'things'}` : 'Saved'">
    <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><path d="M16 28c-1-.9-12-8.6-12-16.2C4 7.5 7.2 4.5 11 4.5c2.2 0 4 1.1 5 2.8 1-1.7 2.8-2.8 5-2.8 3.8 0 7 3 7 7.3C28 19.4 17 27.1 16 28z" :fill="saved.total.value ? 'var(--ds-hibiscus)' : 'none'" :stroke="saved.total.value ? 'var(--ds-hibiscus)' : 'currentColor'" stroke-width="2.5" /></svg>
    <span class="hidden lg:inline">Saved</span>
    <ClientOnly><span v-if="saved.total.value" class="badge">{{ saved.total.value }}</span></ClientOnly>
  </NuxtLink>
</template>

<style scoped>
.saved-link { position: relative; display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 0.25rem; font-size: 0.875rem; font-weight: 600; color: var(--ds-ink); }
.saved-link:hover span:not(.badge) { text-decoration: underline; }
.saved-link:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; border-radius: 8px; }
@media (max-width: 1023px) { .badge { position: absolute; top: 2px; right: -4px; } .saved-link { justify-content: center; min-width: 44px; padding: 0; } }
.badge { min-width: 1.25rem; height: 1.25rem; padding: 0 0.3rem; border-radius: 999px; background: var(--ds-ink); color: #fff; font-size: 0.6875rem; font-weight: 800; line-height: 1.25rem; text-align: center; }
</style>
