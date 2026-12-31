<script setup lang="ts">
/**
 * Leads from a CSV (#1095): the file is read by the server first, which says
 * what it would add and what it skips, with why; nothing is saved until Add.
 */
import { LEAD_KIND_WORDS, LEAD_STAGE_WORDS, type LeadKind, type LeadStage } from '../../shared/utils/pipeline'
import { fetchProblem, staffCedis } from '../../../booking/shared/utils/staff'

interface Read { added: number, leads: Array<{ row: number, kind: LeadKind, name: string, stage: LeadStage, valuePesewas: number | null, nextOn: string | null, owner: string | null, ownerFound: boolean }>, skipped: Array<{ row: number, name: string, why: string }> }
const open = defineModel<boolean>('open', { required: true })
defineProps<{ maxRows: number }>()
const emit = defineEmits<{ added: [] }>()
const toast = useToast()
const csv = ref('')
const fileName = ref('')
const read = ref<Read | null>(null)
const problem = ref('')
const busy = ref(false)
watch(open, (o) => { if (o) { csv.value = ''; fileName.value = ''; read.value = null; problem.value = '' } })

async function send(confirm: boolean) {
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<Read>('/api/admin/pipeline/import', { method: 'POST', body: { csv: csv.value, confirm } })
    if (!confirm) { read.value = r; return }
    toast.add({ title: r.added === 1 ? '1 lead added' : `${r.added} leads added`, description: r.skipped.length ? `${r.skipped.length} skipped` : undefined, color: 'success' })
    open.value = false
    emit('added')
  }
  catch (e) {
    problem.value = fetchProblem(e).message
  }
  finally {
    busy.value = false
  }
}
async function choose(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  read.value = null
  problem.value = ''
  if (!f) return
  fileName.value = f.name
  // Excel's plain "CSV" on Windows isn't UTF-8: read that way, Café would lose its é
  const bytes = await f.arrayBuffer()
  try { csv.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { csv.value = new TextDecoder('windows-1252').decode(bytes) }
  if (!csv.value.trim()) { problem.value = 'The file is empty.'; return }
  await send(false)
}
</script>

<template>
  <UModal v-model:open="open" title="Import leads from a CSV" :description="`Its first line names the columns: name and kind, and if you like contact, role, stage, value, source, owner, next step, next date and notes. Up to ${maxRows.toLocaleString('en-GB')} rows.`">
    <template #body>
      <div class="space-y-4">
        <UFormField label="The file" name="csv" help="The Growth Tracker's export works as it is.">
          <input type="file" accept=".csv,text/csv" class="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-elevated file:px-3 file:py-2 file:text-sm file:font-medium" aria-label="CSV file" @change="choose">
        </UFormField>
        <p v-if="problem" role="alert" class="text-sm text-error">{{ problem }}</p>
        <USkeleton v-if="busy && !read" class="h-20 w-full" />
        <template v-if="read">
          <section aria-label="What will be added">
            <h3 class="text-sm font-semibold text-highlighted">{{ read.leads.length ? `${read.leads.length} to add` : 'Nothing to add' }}</h3>
            <ul v-if="read.leads.length" class="mt-1 max-h-56 divide-y divide-default overflow-y-auto rounded-md border border-default text-sm" tabindex="0">
              <li v-for="l in read.leads" :key="l.row" class="px-3 py-2">
                <span class="font-medium">{{ l.name }}</span>
                <span class="block text-muted">{{ LEAD_KIND_WORDS[l.kind] }} · {{ LEAD_STAGE_WORDS[l.stage] }}{{ l.valuePesewas != null ? ` · ${staffCedis(l.valuePesewas)}` : '' }}{{ l.nextOn ? ` · next ${l.nextOn}` : '' }}</span>
                <span v-if="!l.ownerFound" class="block text-warning">"{{ l.owner }}" isn't a sys-admin here, so it will be yours</span>
              </li>
            </ul>
          </section>
          <section v-if="read.skipped.length" aria-label="What is skipped">
            <h3 class="text-sm font-semibold text-highlighted">{{ read.skipped.length }} skipped</h3>
            <ul class="mt-1 max-h-40 list-disc overflow-y-auto pl-5 text-sm text-muted" tabindex="0">
              <li v-for="s in read.skipped" :key="s.row">Row {{ s.row }}, {{ s.name }}: {{ s.why }}</li>
            </ul>
          </section>
        </template>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton label="Cancel" color="neutral" variant="ghost" @click="open = false" />
        <UButton :label="read?.leads.length ? `Add ${read.leads.length}` : 'Add'" :loading="busy" :disabled="!read?.leads.length" @click="send(true)" />
      </div>
    </template>
  </UModal>
</template>
