<script setup lang="ts">
/**
 * Beside System → Planner's Finding places and roads (#1270, D467): whether
 * the company chosen can answer, and this month's look-ups against R39. A
 * company with no key falls back without a sound for guests, so it is said here.
 */
const { data, refresh, error } = useFetch<{ provider: string, ready: boolean, ours: boolean, used: number, most: number }>('/api/admin/places', { key: 'admin-places', server: false, lazy: true })
defineExpose({ refresh })
const n = (x: number) => x.toLocaleString('en-GB')
const words = computed(() => {
  const d = data.value
  if (!d) return null
  if (d.provider === 'builtin') return { warn: false, text: 'Our own list answers. Nothing a guest types to find a place leaves their phone.' }
  if (!d.ready) return { warn: true, text: 'The company chosen has no key in Railway, so our own list is answering.' }
  if (d.ours) return { warn: false, text: 'Our own OpenStreetMap server answers. Its look-ups cost nothing and aren\'t counted.' }
  return d.used >= d.most
    ? { warn: true, text: `This month's ${n(d.most)} look-ups are used up, so our own list is answering. The limit is R39 in System → Rules.` }
    : { warn: false, text: `${n(d.used)} of ${n(d.most)} look-ups used this month (R39 in System → Rules).` }
})
</script>

<template>
  <p v-if="error" class="text-sm text-muted">Who is answering couldn't be read. <UButton variant="link" size="sm" class="p-0" @click="refresh()">Try again</UButton></p>
  <p v-else-if="words" data-places-status class="text-sm" :class="words.warn ? 'font-medium text-warning' : 'text-muted'">{{ words.text }}</p>
</template>
