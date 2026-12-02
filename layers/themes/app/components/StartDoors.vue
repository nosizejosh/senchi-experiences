<script setup lang="ts">
/**
 * The two doors (#196): start from Experiences or from Stays. Links, not a
 * hidden switch, so each door has its own address (/ and /?start=stays),
 * works without script and can be shared. In the header on wide screens on
 * every guest page; under the header on the home page on phones.
 */
withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const route = useRoute()
const current = computed(() => route.path === '/' ? (route.query.start === 'stays' ? 'stays' : 'experiences') : null)
</script>

<template>
  <nav class="doors" :class="{ 'is-compact': compact }" aria-label="Start from">
    <NuxtLink to="/" class="door" :class="{ 'is-on': current === 'experiences' }" :aria-current="current === 'experiences' ? 'page' : undefined">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="16" cy="8" r="3.5" /><path d="M2 18c3 0 3-2 6-2s3 2 6 2 3-2 6-2" /></svg>
      Experiences
    </NuxtLink>
    <NuxtLink :to="{ path: '/', query: { start: 'stays' } }" class="door" :class="{ 'is-on': current === 'stays' }" :aria-current="current === 'stays' ? 'page' : undefined">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 18V8M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" /><circle cx="7" cy="11" r="1.5" /></svg>
      Stays
    </NuxtLink>
  </nav>
</template>

<style scoped>
.doors { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 5px; border-radius: 999px; background: var(--ds-surface-muted); }
.doors.is-compact { width: 21rem; }
.door { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 46px; padding: 0 14px; border-radius: 999px; font-size: 1rem; font-weight: 700; color: var(--ds-ink); white-space: nowrap; transition: background-color 150ms ease-out; }
.door:hover { background: rgb(34 34 34 / 0.05); }
.door.is-on { color: #fff; background: var(--ds-primary); box-shadow: inset 0 2px 6px rgb(0 0 0 / 0.32); }
@media (prefers-reduced-motion: reduce) { .door { transition: none; } }
</style>
