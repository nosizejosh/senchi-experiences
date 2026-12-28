<script setup lang="ts">
/** One risk (#1125, D447): say it was reviewed, change it with a reason, close it or open it again; or add one */
import type { RiskRegister } from '../../server/utils/riskRegister'
import { RISK_CATEGORIES, RISK_SCALE, RISK_TEXT, type RiskCategory } from '../../shared/utils/riskRegister'

const props = defineProps<{ risk: RiskRegister['risks'][number] | null, owners: RiskRegister['owners'], rules: Array<{ id: string, name: string }> }>()
const emit = defineEmits<{ close: [], saved: [] }>()
const toast = useToast()
const OWNER = 'platform-owner'
const start = () => ({ name: props.risk?.name ?? '', category: (props.risk?.category ?? 'demand') as RiskCategory, likelihood: props.risk?.likelihood ?? 3, impact: props.risk?.impact ?? 3, owner: props.risk?.ownerId ?? OWNER, warningRules: props.risk?.warnings.map(w => w.id) ?? [], signs: props.risk?.signs ?? '', mitigations: props.risk?.mitigations ?? '' })
const draft = ref(start())
const changed = computed(() => JSON.stringify(draft.value) !== JSON.stringify(start()))
const scale = Array.from({ length: RISK_SCALE }, (_, i) => ({ value: i + 1, label: ['1 · Very low', '2 · Low', '3 · Middling', '4 · High', '5 · Very high'][i]! }))
const kinds = Object.entries(RISK_CATEGORIES).map(([value, label]) => ({ value, label }))
const people = computed(() => props.owners.map(o => ({ value: o.id ?? OWNER, label: o.name })))
const ruleItems = computed(() => props.rules.map(r => ({ value: r.id, label: `${r.id} ${r.name}` })))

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
    await $fetch(`/api/admin/risks${path}` as string, { method, body })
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
function typedOf(x: ReturnType<typeof start>) { const { owner, signs, ...d } = x; return { ...d, ownerId: owner === OWNER ? null : owner, signs: signs.trim() || null } }
/** Only what was changed here: an owner who has lapsed isn't replaced by an edit to something else */
const sent = () => { const [now, was] = [typed(), typedOf(start())]; return Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof typeof was]))) }
const add = () => send('', 'POST', typed(), 'Risk added')
const save = () => send(`/${props.risk!.id}`, 'PATCH', { ...sent(), reason: reason.value, basedOn: props.risk!.updatedAt }, 'Risk saved')
const review = () => send(`/${props.risk!.id}/review`, 'POST', { basedOn: props.risk!.updatedAt }, 'Reviewed today')
const close = (closed: boolean) => send(`/${props.risk!.id}/close`, 'POST', { closed, reason: reason.value, basedOn: props.risk!.updatedAt }, closed ? 'Risk closed' : 'Risk opened again')
</script>

<template>
  <USlideover :open="true" :title="risk?.name ?? 'A new risk'" :description="risk ? `Score ${risk.score}: ${risk.likelihood} × ${risk.impact}. ${risk.closed ? 'Closed.' : `Last reviewed ${risk.reviewedOn}.`}` : 'What could hurt the business, and who watches it.'" :ui="{ content: 'max-w-xl' }" @update:open="(v: boolean) => { if (!v) shut() }">
    <template #body>
      <div class="space-y-6" data-risk-open>
        <div v-if="risk && !risk.closed && !changed" class="space-y-2 rounded-lg border border-default p-3 text-sm">
          <p>Still right as it is? Say so and its next review is counted from today.</p>
          <UButton label="Reviewed, nothing to change" icon="i-lucide-check" :loading="busy" @click="review" />
        </div>

        <div v-if="!risk?.closed" class="space-y-4">
          <UFormField label="Name" name="name"><UInput v-model="draft.name" class="w-full" :maxlength="RISK_TEXT.name" /></UFormField>
          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField label="How likely" name="likelihood"><USelect v-model="draft.likelihood" :items="scale" class="w-full" /></UFormField>
            <UFormField label="How bad" name="impact"><USelect v-model="draft.impact" :items="scale" class="w-full" /></UFormField>
            <UFormField label="Kind" name="category"><USelect v-model="draft.category" :items="kinds" class="w-full" /></UFormField>
            <UFormField label="Owner" name="owner"><USelect v-model="draft.owner" :items="people" class="w-full" /></UFormField>
          </div>
          <UFormField label="Warning rules" name="rules" help="When one of them is crossed, so is this risk."><USelectMenu v-model="draft.warningRules" multiple value-key="value" :items="ruleItems" placeholder="None" class="w-full" /></UFormField>
          <UFormField label="Other warning signs" name="signs" help="What no rule measures."><UTextarea v-model="draft.signs" class="w-full" :rows="2" :maxlength="RISK_TEXT.signs" /></UFormField>
          <UFormField label="What is done about it" name="mitigations"><UTextarea v-model="draft.mitigations" class="w-full" :rows="4" :maxlength="RISK_TEXT.mitigations" /></UFormField>
        </div>

        <div v-if="risk && (changed || closing || risk.closed)" class="space-y-3 rounded-lg border border-default p-3">
          <UFormField label="Why" name="reason" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" :maxlength="RISK_TEXT.reason" /></UFormField>
          <div class="flex flex-wrap justify-end gap-2">
            <UButton v-if="risk.closed" label="Open it again" :disabled="reason.trim().length < 3" :loading="busy" @click="close(false)" />
            <UButton v-else-if="closing" label="Close the risk" color="error" :disabled="reason.trim().length < 3" :loading="busy" @click="close(true)" />
            <template v-else>
              <UButton label="Undo" color="neutral" variant="ghost" @click="draft = start(); problem = ''" />
              <UButton label="Save" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
            </template>
          </div>
        </div>
        <UButton v-if="!risk" label="Add the risk" :loading="busy" @click="add" />
        <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
        <UButton v-if="risk && !risk.closed && !changed" :label="closing ? 'Keep it open' : 'It is no longer a risk…'" color="neutral" variant="ghost" size="sm" @click="closing = !closing" />
        <RiskHistory v-if="risk" :url="`/api/admin/risks/${risk.id}`" />
      </div>
    </template>
  </USlideover>
</template>
