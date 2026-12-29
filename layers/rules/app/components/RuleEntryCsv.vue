<script setup lang="ts">
/**
 * A CSV of costs, balances or ad spend (#1091, D432): checked first, with each
 * row that can't be read named by its line and why; then the rows that can are
 * saved. Nothing is kept by checking.
 */
import { CSV_COLUMNS, type EntryKind, type Refused } from '../../shared/measures/entries'

const props = defineProps<{ kind: EntryKind, example: string }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
const csv = ref('')
const answer = ref<{ ready: number, refused: Refused[] } | null>(null)
const busy = ref(false)
const problem = ref('')
watch(csv, () => { answer.value = null })
async function pick(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) csv.value = await file.text()
  // So the same file, put right, can be chosen again
  input.value = ''
}
async function send(save: boolean) {
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<{ ready: number, refused: Refused[], saved: { added: number, corrected: number, same: number } | null }>('/api/admin/rule-entries/import', { method: 'POST', body: { kind: props.kind, csv: csv.value, save } })
    if (r.saved) {
      toast.add({ title: `${r.saved.added + r.saved.corrected} saved`, description: `${r.saved.added} new, ${r.saved.corrected} corrected, ${r.saved.same} as they were${r.refused.length ? `. ${r.refused.length} not read` : ''}.`, color: 'success' })
      // What couldn't be read stays, to be put right
      const kept = r.refused
      csv.value = ''
      await nextTick()
      if (kept.length) answer.value = { ready: 0, refused: kept }
      emit('saved')
    }
    else answer.value = r
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t work. Try again in a moment.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <details class="rounded-lg border border-default p-3">
    <summary class="cursor-pointer text-sm font-medium text-highlighted">Import a CSV</summary>
    <div class="mt-3 space-y-3">
      <p class="text-sm text-muted">Columns: <code>{{ CSV_COLUMNS[kind].join(', ') }}</code>, amounts in cedis. For example <code>{{ example }}</code>. An amount already here for the same thing is corrected.</p>
      <label class="block text-sm"><span class="font-medium">Choose a file</span> <input type="file" accept=".csv,text/csv" class="mt-1 block w-full text-sm" @change="pick"></label>
      <UFormField label="Or paste it"><UTextarea v-model="csv" class="w-full font-mono" :rows="5" /></UFormField>
      <div class="flex flex-wrap items-center gap-2">
        <UButton label="Check it" color="neutral" variant="outline" :disabled="!csv.trim()" :loading="busy" @click="send(false)" />
        <UButton v-if="answer?.ready" :label="`Save ${answer.ready} ${answer.ready === 1 ? 'row' : 'rows'}`" :loading="busy" @click="send(true)" />
      </div>
      <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <div v-if="answer" class="space-y-2 text-sm" role="status" data-csv-answer>
        <p v-if="answer.ready || !answer.refused.length">{{ answer.ready }} {{ answer.ready === 1 ? 'row' : 'rows' }} can be saved.</p>
        <template v-if="answer.refused.length">
          <p class="font-medium">{{ answer.refused.length }} can't be read, and won't be saved:</p>
          <ul class="max-h-60 space-y-1 overflow-y-auto" tabindex="0" aria-label="Rows that can't be read">
            <li v-for="r in answer.refused" :key="r.line"><b>Line {{ r.line }}:</b> {{ r.why }} <code class="break-all text-xs text-muted">{{ r.text }}</code></li>
          </ul>
        </template>
      </div>
    </div>
  </details>
</template>
