<script setup lang="ts">
/** The history of offer code or affiliate changes in System → Gift cards and codes (#62, D171): what, when, who, why, each field */
defineProps<{ rows: Array<{ id: string, what: string, at: string, by: string, reason: string, added: boolean, changes: Array<{ field: string, before: unknown, after: unknown }> }> }>()
const show = (v: unknown) => v === null || v === undefined ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v)
</script>

<template>
  <section class="space-y-2">
    <h2 class="text-sm font-semibold text-highlighted">History</h2>
    <p v-if="!rows.length" class="text-sm text-muted">No changes yet.</p>
    <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
      <li v-for="h in rows" :key="h.id" class="p-3">
        <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.what }} {{ h.added ? 'added' : 'changed' }} · {{ h.by }} · “{{ h.reason }}”
        <span v-if="!h.added" class="block text-xs text-muted">{{ h.changes.map(c => `${c.field}: ${show(c.before)} → ${show(c.after)}`).join(' · ') || 'nothing that shows' }}</span>
      </li>
    </ul>
  </section>
</template>
