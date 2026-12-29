<script setup lang="ts">
/** Every change to a risk or a paper, newest first (#1125) */
const props = defineProps<{ url: string }>()
interface Line { id: string, what: string, at: string, by: string, reason: string | null, changes: Array<{ field: string, before: string, after: string }> }
const { data, error } = useFetch<{ history: Line[] }>(() => props.url, { key: `risk-history-${props.url}`, server: false })
const WHAT: Record<string, string> = { added: 'Added', changed: 'Changed', reviewed: 'Reviewed, nothing changed', closed: 'Closed', opened: 'Opened again', renewed: 'Renewed' }
</script>

<template>
  <section class="space-y-2 text-sm" aria-label="History">
    <h3 class="font-medium text-highlighted">History</h3>
    <p v-if="error" class="text-error">It didn't load. Try again in a moment.</p>
    <p v-else-if="!data" class="text-muted">Loading…</p>
    <ul v-else class="divide-y divide-default rounded-lg border border-default">
      <li v-for="h in data.history" :key="h.id" class="p-3">
        <b class="font-medium">{{ WHAT[h.what] ?? h.what }}</b> · {{ h.at.slice(0, 16).replace('T', ' ') }} · {{ h.by }}<template v-if="h.reason"> · “{{ h.reason }}”</template>
        <span v-if="h.changes.length" class="block text-xs break-words text-muted">{{ h.changes.map(c => `${c.field}: ${c.before} → ${c.after}`).join(' · ') }}</span>
      </li>
    </ul>
  </section>
</template>
