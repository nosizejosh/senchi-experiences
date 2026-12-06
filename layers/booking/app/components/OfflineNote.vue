<script setup lang="ts">
/**
 * No signal (#52): a line at the top of the trip hub and the trip card when
 * the phone is offline. The page itself comes from the phone (the app's
 * worker keeps the last copy of each guest page, D50), so it says how old
 * what you see may be. Emits `back` when the signal returns, so the page can
 * fetch the latest at once.
 */
defineProps<{ text: string }>()
const emit = defineEmits<{ back: [] }>()
const offline = ref(false)
const down = () => { offline.value = true }
const up = () => {
  offline.value = false
  emit('back')
}
onMounted(() => {
  offline.value = !navigator.onLine
  window.addEventListener('offline', down)
  window.addEventListener('online', up)
})
onBeforeUnmount(() => {
  window.removeEventListener('offline', down)
  window.removeEventListener('online', up)
})
</script>

<template>
  <p v-if="offline" class="offline" role="status">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2 8.8a15 15 0 0 1 4.2-2.5M10.7 5.1A15 15 0 0 1 22 8.8M5 12.9a10 10 0 0 1 5.2-2.7M16.8 11.1a10 10 0 0 1 2.2 1.8M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M3 3l18 18" /></svg>
    <span>{{ text }}</span>
  </p>
</template>

<style scoped>
.offline { display: flex; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.75rem; padding: 0.75rem 0.875rem; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); color: var(--ds-ink); font-size: 0.875rem; }
.offline svg { flex: none; margin-top: 0.0625rem; }
</style>
