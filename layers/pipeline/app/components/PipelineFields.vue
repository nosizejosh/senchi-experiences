<script setup lang="ts">
/**
 * A lead's fields (#1095), for adding one and for changing it. The value is
 * typed in cedis and kept in pesewas. A next step asks for its day beside it.
 */
import { LEAD_KIND_WORDS, LEAD_KINDS, LEAD_TEXT, type LeadKind } from '../../shared/utils/pipeline'

export interface LeadDraft { kind: LeadKind, name: string, contactName: string, contactRole: string, value: string, source: string, ownerId: string, nextStep: string, nextOn: string, notes: string }
const draft = defineModel<LeadDraft>({ required: true })
const props = defineProps<{ owners: Array<{ id: string, name: string }>, /** Someone it was given to who can't open the pipeline any more */ ownerName?: string | null, /** Where other leads came from, to pick again */ sources?: string[] }>()
const kinds = LEAD_KINDS.map(k => ({ value: k, label: LEAD_KIND_WORDS[k] }))
const owners = computed(() => [{ value: 'nobody', label: 'Nobody' }, ...props.owners.map(o => ({ value: o.id, label: o.name })), ...(draft.value.ownerId !== 'nobody' && !props.owners.some(o => o.id === draft.value.ownerId) ? [{ value: draft.value.ownerId, label: `${props.ownerName ?? 'Someone'} (no longer a sys-admin)` }] : [])])
const list = useId()
</script>

<template>
  <div class="grid gap-3 sm:grid-cols-2">
    <UFormField label="Name" name="name" required class="sm:col-span-2">
      <UInput v-model="draft.name" class="w-full" :maxlength="LEAD_TEXT.name" />
    </UFormField>
    <UFormField label="What it is" name="kind">
      <USelect v-model="draft.kind" :items="kinds" class="w-full" />
    </UFormField>
    <UFormField label="Owner" name="owner">
      <USelect v-model="draft.ownerId" :items="owners" class="w-full" />
    </UFormField>
    <UFormField label="Next step" name="nextStep" class="sm:col-span-2">
      <UInput v-model="draft.nextStep" class="w-full" :maxlength="LEAD_TEXT.nextStep" placeholder="Ring HR about the staff day" />
    </UFormField>
    <UFormField label="On" name="nextOn">
      <UInput v-model="draft.nextOn" type="date" class="w-full" />
    </UFormField>
    <UFormField label="Value, GH₵" name="value" help="Your best guess. It isn't counted as money anywhere">
      <UInput v-model="draft.value" inputmode="decimal" class="w-full" placeholder="12,000" />
    </UFormField>
    <UFormField label="Contact" name="contactName" help="Who you talk to there">
      <UInput v-model="draft.contactName" class="w-full" :maxlength="LEAD_TEXT.contactName" autocomplete="off" />
    </UFormField>
    <UFormField label="Their role" name="contactRole">
      <UInput v-model="draft.contactRole" class="w-full" :maxlength="LEAD_TEXT.contactRole" />
    </UFormField>
    <UFormField label="Where it came from" name="source" class="sm:col-span-2">
      <UInput v-model="draft.source" class="w-full" :maxlength="LEAD_TEXT.source" :list="list" placeholder="A friend, an event, LinkedIn" />
      <datalist :id="list"><option v-for="s in sources ?? []" :key="s" :value="s" /></datalist>
    </UFormField>
    <UFormField label="Notes" name="notes" class="sm:col-span-2">
      <UTextarea v-model="draft.notes" :rows="4" class="w-full" :maxlength="LEAD_TEXT.notes" />
    </UFormField>
  </div>
</template>
