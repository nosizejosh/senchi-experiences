<script setup lang="ts">
/** Whether this one partner's paper agreement needs a photo or scan (#1436, D538): a sys-admin's to say, as a business rule is saved (D267) */
import { PARTNER_TYPE_LABEL } from '../../shared/utils/partnerTypes'
import type { PaperCopyOwn } from '../../shared/utils/paperCopyRules'

export interface PaperException { own: PaperCopyOwn | null, byKind: boolean, history: Array<{ id: string, at: string, by: string, reason: string, before: string, after: string }> }
export interface PartnerPaper { copy: { id: string, name: string } | null, needed: boolean, /** For sys-admins alone */ exception: PaperException | null }
const props = defineProps<{ slug: string, partnerId: string, paper: PaperException, kind: string | null }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
const KIND = 'kind'
const own = ref<string>(props.paper.own ?? KIND)
watch(() => props.paper.own, (v) => { own.value = v ?? KIND })
const reason = ref('')
const busy = ref(false)
const items = computed(() => [{ value: KIND, label: `As its kind: ${props.paper.byKind ? 'needs a copy' : 'no copy needed'}` }, { value: 'needed', label: 'Needs a copy' }, { value: 'not_needed', label: 'No copy needed' }])
const next = computed(() => own.value === KIND ? null : own.value)
async function save() {
  busy.value = true
  try {
    await $fetch(`/api/host/${props.slug}/partners/${props.partnerId}/paper-copy`, { method: 'PUT', body: { own: next.value, was: props.paper.own, reason: reason.value } })
    toast.add({ title: 'Saved', color: 'success' })
    reason.value = ''
    emit('saved')
  }
  catch (caught) { toast.add({ title: 'Not saved', description: asApiError(caught).data?.message ?? asApiError(caught).data?.statusMessage ?? 'Something went wrong', color: 'error' }) }
  finally { busy.value = false }
}
</script>

<template>
  <UCard id="paper-copy">
    <template #header>
      <h2 class="font-semibold">A copy of the paper agreement</h2>
      <p class="text-sm text-muted">Whether this partner needs a photo or scan of a paper agreement. Only 82Brands sees and changes this. Each kind's answer is in System → Agreements.</p>
    </template>
    <div class="space-y-4">
      <UFormField :label="`For this partner (${PARTNER_TYPE_LABEL[kind ?? 'other'] ?? 'Partner'})`"><USelect v-model="own" :items="items" class="w-full" /></UFormField>
      <template v-if="next !== paper.own">
        <UFormField label="Why" help="Kept in the history"><UInput v-model="reason" maxlength="300" class="w-full" /></UFormField>
        <UButton label="Save this" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
      </template>
      <details v-if="paper.history.length" class="text-sm">
        <summary class="cursor-pointer text-muted">History ({{ paper.history.length }})</summary>
        <ul class="mt-2 space-y-1 text-muted"><li v-for="h in paper.history" :key="h.id">{{ h.at.slice(0, 16).replace('T', ' ') }} · {{ h.by }} · {{ h.before }} → {{ h.after }} · “{{ h.reason }}”</li></ul>
      </details>
    </div>
  </UCard>
</template>
