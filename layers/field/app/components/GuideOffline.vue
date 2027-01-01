<script setup lang="ts">
/** With no signal: that this is a copy, and how old (#1128). The app's worker keeps the page (D50) */
const props = defineProps<{ offline: boolean, /** When the page was made */ readAt: string }>()
/** "9:40 this morning", "18:05 yesterday", "14:20 on Tuesday 5 January", by the phone's own clock: it is their day */
const when = computed(() => {
  const d = new Date(props.readAt)
  const at = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const ago = Math.round((day(new Date()) - day(d)) / 86_400_000)
  if (ago === 0) return `${at} ${d.getHours() < 12 ? 'this morning' : d.getHours() < 18 ? 'this afternoon' : 'this evening'}`
  return ago === 1 ? `${at} yesterday` : `${at} on ${formatDate(d, { weekday: 'long', day: 'numeric', month: 'long' })}`
})
</script>

<template>
  <div role="status">
    <p v-if="offline" class="flex items-center gap-3 bg-ds-surface-tint px-4 py-3.5 font-semibold text-ds-ink">
      <svg width="24" height="24" viewBox="0 0 24 24" class="flex-none" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M5 12.86a10 10 0 0 1 5.17-2.69m8.83 2.69a10 10 0 0 0-2-1.52M2 8.82a15 15 0 0 1 4.18-2.64M22 8.82a15 15 0 0 0-11.29-3.76M2 2l20 20" /></svg>
      No signal. This is the guide as I had it at {{ when }}.
    </p>
  </div>
</template>
