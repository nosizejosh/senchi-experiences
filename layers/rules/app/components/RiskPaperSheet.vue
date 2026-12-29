<script setup lang="ts">
/** One licence, registration, cover or filing (#1125, D448): its date, renewing it, closing it; or add one */
import type { RiskRegister } from '../../server/utils/riskRegister'
import { PAPER_KINDS, PAPER_MONTHS_MAX, RISK_TEXT, type PaperKind } from '../../shared/utils/riskRegister'

const props = defineProps<{ paper: RiskRegister['papers'][number] | null, owners: RiskRegister['owners'] }>()
const emit = defineEmits<{ close: [], saved: [] }>()
const toast = useToast()
const OWNER = 'platform-owner'
const start = () => ({ name: props.paper?.name ?? '', kind: (props.paper?.kind ?? 'licence') as PaperKind, lapsesOn: props.paper?.lapsesOn ?? '', everyMonths: props.paper?.everyMonths ?? 0, owner: props.paper?.ownerId ?? OWNER, note: props.paper?.note ?? '' })
const draft = ref(start())
const changed = computed(() => JSON.stringify(draft.value) !== JSON.stringify(start()))
const kinds = Object.entries(PAPER_KINDS).map(([value, label]) => ({ value, label }))
const people = computed(() => props.owners.map(o => ({ value: o.id ?? OWNER, label: o.name })))
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const reason = ref('')
const closing = ref(false)
const busy = ref(false)
const problem = ref('')
/** Someone else changed it: closing this reads theirs, so opening it again shows them */
const old = ref(false)
function shut() {
  emit('close')
  if (old.value) emit('saved')
}
async function send(path: string, method: 'POST' | 'PATCH', body: Record<string, unknown>, said: string) {
  busy.value = true
  problem.value = ''
  try {
    await $fetch(`/api/admin/risk-papers${path}` as string, { method, body })
    toast.add({ title: said, color: 'success' })
    emit('close')
    emit('saved')
  }
  catch (e) {
    old.value ||= (e as { statusCode?: number }).statusCode === 409
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t save. Try again.'
  }
  finally {
    busy.value = false
  }
}
const typed = () => typedOf(draft.value)
function typedOf(d: ReturnType<typeof start>) { return { name: d.name, kind: d.kind, lapsesOn: d.lapsesOn || null, everyMonths: d.everyMonths || null, ownerId: d.owner === OWNER ? null : d.owner, note: d.note.trim() || null } }
/** Only what was changed here */
const sent = () => { const [now, was] = [typed(), typedOf(start())]; return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k as keyof typeof was])) }
const add = () => send('', 'POST', typed(), 'Date added')
const save = () => send(`/${props.paper!.id}`, 'PATCH', { ...sent(), reason: reason.value, basedOn: props.paper!.updatedAt }, 'Saved')
const close = (closed: boolean) => send(`/${props.paper!.id}/close`, 'POST', { closed, reason: reason.value, basedOn: props.paper!.updatedAt }, closed ? 'Closed' : 'Opened again')
</script>

<template>
  <USlideover :open="true" :title="paper?.name ?? 'A new date'" :description="paper ? paper.closed ? 'Closed.' : paper.lapsesOn ? `${dayWords(paper.lapsesOn)}. ${paper.says}.` : 'Nobody has given it a date yet, so it may have lapsed already.' : 'A licence, a registration, cover or a filing with a day it lapses or falls due.'" :ui="{ content: 'max-w-xl' }" @update:open="(v: boolean) => { if (!v) shut() }">
    <template #body>
      <div class="space-y-6" data-paper-open>
        <div v-if="!paper?.closed" class="space-y-4">
          <UFormField label="Lapses or falls due on" name="lapsesOn" help="The day on the paper itself.">
            <div class="flex flex-wrap items-center gap-2">
              <UInput v-model="draft.lapsesOn" type="date" class="w-44" />
              <UButton v-if="paper?.next && draft.lapsesOn !== paper.next" :label="`Renewed to ${dayWords(paper.next)}`" size="sm" color="neutral" variant="outline" @click="draft.lapsesOn = paper!.next!" />
            </div>
          </UFormField>
          <UFormField label="Comes round every" name="everyMonths" help="In months, such as 12. 0 when the next day is only known once it is renewed."><UInputNumber v-model="draft.everyMonths" :min="0" :max="PAPER_MONTHS_MAX" class="w-36" /></UFormField>
          <UFormField label="Name" name="name"><UInput v-model="draft.name" class="w-full" :maxlength="RISK_TEXT.name" /></UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="Kind" name="kind"><USelect v-model="draft.kind" :items="kinds" class="w-full" /></UFormField>
            <UFormField label="Owner" name="owner"><USelect v-model="draft.owner" :items="people" class="w-full" /></UFormField>
          </div>
          <UFormField label="Note" name="note" help="Who issues it, and where the paper is kept. No account or ID numbers."><UTextarea v-model="draft.note" class="w-full" :rows="2" :maxlength="RISK_TEXT.note" /></UFormField>
        </div>

        <div v-if="paper && (changed || closing || paper.closed)" class="space-y-3 rounded-lg border border-default p-3">
          <UFormField label="Why" name="reason" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" :maxlength="RISK_TEXT.reason" /></UFormField>
          <div class="flex flex-wrap justify-end gap-2">
            <UButton v-if="paper.closed" label="Open it again" :disabled="reason.trim().length < 3" :loading="busy" @click="close(false)" />
            <UButton v-else-if="closing" label="Close it" color="error" :disabled="reason.trim().length < 3" :loading="busy" @click="close(true)" />
            <template v-else>
              <UButton label="Undo" color="neutral" variant="ghost" @click="draft = start(); problem = ''" />
              <UButton label="Save" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
            </template>
          </div>
        </div>
        <UButton v-if="!paper" label="Add it" :loading="busy" @click="add" />
        <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
        <UButton v-if="paper && !paper.closed && !changed" :label="closing ? 'Keep it' : 'It isn\'t needed any more…'" color="neutral" variant="ghost" size="sm" @click="closing = !closing" />
        <RiskHistory v-if="paper" :url="`/api/admin/risk-papers/${paper.id}`" />
      </div>
    </template>
  </USlideover>
</template>
