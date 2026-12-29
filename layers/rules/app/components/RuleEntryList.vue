<script setup lang="ts">
/** Balances or days of ad spend as entered, newest first, with who and when, and a way to take one off (#1091) */
import type { EntryRow } from '../../shared/measures/entries'

defineProps<{ rows: EntryRow[], what: (r: EntryRow) => string, amount: (pesewas: number) => string, none: string }>()
defineEmits<{ off: [row: EntryRow] }>()
</script>

<template>
  <p v-if="!rows.length" class="text-sm text-muted">{{ none }}</p>
  <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
    <li v-for="r in rows" :key="r.id" class="flex items-start justify-between gap-3 p-3" :data-entry="r.id">
      <span class="min-w-0"><span class="font-medium">{{ amount(r.amountPesewas) }}</span> · <span class="break-words">{{ what(r) }}</span><span class="block text-xs text-muted">{{ r.by }} · {{ r.enteredAt.slice(0, 16).replace('T', ' ') }}{{ r.how === 'csv' ? ' · from a CSV' : '' }}</span></span>
      <UButton icon="i-lucide-x" color="neutral" variant="ghost" size="sm" :aria-label="`Take off ${amount(r.amountPesewas)}, ${what(r)}`" @click="$emit('off', r)" />
    </li>
  </ul>
</template>
