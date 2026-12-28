<script setup lang="ts">
/**
 * One business rule (#1086, D430): what it measures, what is done about a
 * breach, its limits and levels with their bounds, its owner and its history.
 * A change needs two-step sign-in, a reason and the version read; someone
 * else's save meanwhile is refused. `rulebook` is what level 2 asks first.
 */
import type { ListedRule } from '../../server/utils/rulebook'
import { ruleLimitWords, type BusinessRule } from '../../shared/utils/rulebook'
import { ruleClockWords, type NumberField, type RuleField, type RuleValues } from '../../../shared/shared/utils/ruleSettings'

const props = defineProps<{ id: string }>()
const emit = defineEmits<{ close: [], saved: [] }>()
const toast = useToast()
const route = useRoute()

interface One {
  rule: ListedRule | null, title: string, applies: string, fields: RuleField[], defaults: RuleValues, settings: RuleValues, updatedAt: string | null
  levels: Record<string, { label: string, does: string }>, states: Record<string, { label: string, says: string }>
  owner: { now: string, updatedAt: string | null, lapsed: string | null, options: Array<{ value: string, label: string }> } | null
  accepted: number, acceptedFirst: number
  history: Array<{ id: string, at: string, by: string, reason: string, changes: Array<{ field: string, label: string, before: string, after: string }> }>
}
const { data: one, error, refresh } = useFetch<One>(() => `/api/admin/rulebook/${props.id}`, { key: `admin-rule-${props.id}`, server: false })
const draft = ref<RuleValues>({})
const owner = ref('')
watch(one, (o) => {
  if (!o) return
  draft.value = { ...o.settings }
  owner.value = o.owner?.now ?? ''
  letGo.value = false
}, { immediate: true })

const changes = computed(() => one.value?.fields.filter(f => draft.value[f.key] !== one.value!.settings[f.key]) ?? [])
const lapsed = computed(() => one.value?.owner?.lapsed ?? null)
/** An owner who is no longer a sys-admin can be let go of for good by keeping the platform's owner */
const letGo = ref(false)
const newOwner = computed(() => !!one.value?.owner && (owner.value !== one.value.owner.now || letGo.value))
const ownerName = (v: string) => one.value?.owner?.options.find(o => o.value === v)?.label ?? ''
const isLevel = (f: RuleField) => !!one.value?.rule?.levels.some(l => l.key === f.key)
const targetOf = (f: RuleField) => one.value?.rule?.levels.find(l => l.key === f.key)
/** Level 2 waits for enough responses accepted unchanged; the server refuses it too */
const tooSoon = computed(() => !!one.value && one.value.accepted < one.value.acceptedFirst)
const levels = (f: RuleField) => Object.entries(one.value!.levels).map(([k, l]) => ({ value: Number(k), label: `${k} · ${l.label}`, disabled: k === '2' && tooSoon.value && one.value!.settings[f.key] !== 2 }))
const times = (f: NumberField) => {
  const out: Array<{ label: string, value: number }> = []
  for (let m = f.min; m <= f.max; m += f.step ?? 15) out.push({ label: ruleClockWords(m), value: m })
  return out
}
const UNITS: Partial<Record<NumberField['unit'], string>> = { hours: 'hours', minutes: 'minutes', days: 'days', months: 'months', percent: '%', cedis: 'cedis', basisPoints: 'hundredths of a % (150 is 1.50%)' }
const said = (f: RuleField, v: unknown) => isLevel(f) ? `${v} · ${one.value!.levels[String(v)]?.label}` : ruleLimitWords({ notSet: one.value?.rule?.notSet } as BusinessRule, f, v)

const reason = ref('')
const busy = ref(false)
const problem = ref('')
async function save() {
  if (!one.value) return
  busy.value = true
  problem.value = ''
  let kept = false
  try {
    if (changes.value.length) {
      await $fetch(`/api/admin/rulebook/${props.id}`, { method: 'PUT', body: { settings: draft.value, reason: reason.value, basedOn: one.value.updatedAt } })
      kept = true
    }
    if (newOwner.value) await $fetch(`/api/admin/rulebook/${props.id}/owner`, { method: 'PUT', body: { owner: owner.value, reason: reason.value, basedOn: one.value.owner!.updatedAt } })
    toast.add({ title: `${props.id === 'rulebook' ? 'How the rules work' : props.id} saved`, description: changes.value.length ? one.value.applies : 'It is theirs from now on.', color: 'success' })
    reason.value = ''
    await refresh()
    emit('saved')
  }
  catch (e) {
    const err = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
    problem.value = kept ? `The limits are saved, the owner isn't: ${err}` : err
    // What was kept is read again; the owner picked stays picked
    if (kept) {
      const picked = owner.value
      await refresh()
      owner.value = picked
      emit('saved')
    }
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <USlideover :open="true" :title="one?.title ?? id" :description="one?.rule?.measures ?? 'What a rule needs before it acts by itself, how far back a late change is counted, and how long a cash balance is good for.'" :ui="{ content: 'max-w-xl' }" @update:open="(v: boolean) => { if (!v) emit('close') }">
    <template #body>
      <p v-if="error" class="text-sm text-error">This rule didn't load: {{ error.statusMessage ?? error.message }}</p>
      <p v-else-if="!one" class="text-sm text-muted">Loading…</p>
      <div v-else class="space-y-6" :data-rule-open="id">
        <dl v-if="one.rule" class="space-y-3 text-sm">
          <div><dt class="font-medium text-highlighted">Checked</dt><dd class="text-muted">{{ one.rule.checked }}</dd></div>
          <div><dt class="font-medium text-highlighted">{{ one.states[one.rule.state]!.label }}</dt><dd class="text-muted" data-rule-state>{{ [one.states[one.rule.state]!.says, one.rule.except].filter(Boolean).join(' ') }}</dd></div>
          <div><dt class="font-medium text-highlighted">{{ one.rule.state === 'blocked' ? 'What it stops' : 'What is meant to happen when it is crossed' }}</dt><dd class="text-muted">{{ one.rule.response }}</dd></div>
          <div v-if="one.rule.built.length">
            <dt class="font-medium text-highlighted">What the app does today</dt>
            <dd v-for="b in one.rule.built" :key="b.what" class="text-muted">{{ b.what }} ({{ b.decision }}).</dd>
          </div>
          <div v-for="k in one.rule.kept" :key="k.label">
            <dt class="font-medium text-highlighted">{{ k.label }}</dt>
            <dd class="text-muted">{{ k.value }}. <template v-if="!k.page">{{ k.where }}.</template><template v-else>Changed in <NuxtLink :to="`/admin/${route.params.tenant_slug}/system/${k.page}`" class="text-primary underline">{{ k.where }}</NuxtLink>.</template></dd>
          </div>
        </dl>

        <div v-if="one.fields.length" class="space-y-4">
          <UFormField v-for="f in one.fields" :key="f.key" :label="f.label" :help="f.help" :name="f.key">
            <USelect v-if="isLevel(f)" :model-value="Number(draft[f.key])" :items="levels(f)" class="w-full" @update:model-value="(v: number) => { draft[f.key] = v }" />
            <USelect v-else-if="f.kind === 'choice'" :model-value="String(draft[f.key])" :items="f.options.map(o => ({ value: o.value, label: o.label }))" class="w-full" @update:model-value="(v: unknown) => { draft[f.key] = String(v) }" />
            <USelect v-else-if="f.unit === 'time'" :model-value="Number(draft[f.key])" :items="times(f)" class="w-32" @update:model-value="(v: number) => { draft[f.key] = v }" />
            <div v-else class="flex items-center gap-2">
              <UInputNumber :model-value="Number(draft[f.key])" :min="f.min" :max="f.max" :step="f.step ?? 1" :step-snapping="false" @update:model-value="(v: number | null) => { draft[f.key] = Number(v) }" />
              <span class="text-sm text-muted">{{ UNITS[f.unit] ?? '' }}</span>
            </div>
            <p class="mt-1 text-xs text-muted">
              Default {{ said(f, one.defaults[f.key]) }}<template v-if="targetOf(f)"><template v-if="targetOf(f)!.target !== one.settings[f.key]"> · meant for {{ said(f, targetOf(f)!.target) }}</template></template><template v-else-if="f.kind === 'number'"> · {{ said(f, f.min) }} to {{ said(f, f.max) }}</template>
            </p>
          </UFormField>
          <p v-if="one.rule?.levels.length && tooSoon" class="text-xs text-muted">Level 2 opens after {{ one.acceptedFirst }} responses accepted unchanged. This rule has {{ one.accepted }}.</p>
        </div>
        <p v-else class="text-sm text-muted">This is a block with no number to change.</p>

        <UFormField v-if="one.owner" label="Owner" help="A sys-admin. While they aren't one, the rule is the platform's owner's.">
          <USelect v-model="owner" :items="one.owner.options" class="w-full" />
          <div v-if="lapsed" class="mt-2 rounded-md bg-warning/10 p-2 text-sm" data-rule-lapsed>
            <p>{{ lapsed }} owned this and is no longer a sys-admin. It would be theirs again if they became one.</p>
            <UCheckbox v-if="owner === one.owner.now" v-model="letGo" class="mt-1" :label="`Keep it with ${ownerName(one.owner.now)}`" />
          </div>
        </UFormField>

        <div v-if="changes.length || newOwner" class="space-y-3 rounded-lg border border-default p-3" data-rule-review>
          <ul class="space-y-1 text-sm">
            <li v-for="f in changes" :key="f.key">{{ f.label }}: {{ said(f, one.settings[f.key]) }} → <b>{{ said(f, draft[f.key]) }}</b></li>
            <li v-if="newOwner">Owner: {{ lapsed ?? ownerName(one.owner!.now) }} → <b>{{ ownerName(owner) }}</b></li>
          </ul>
          <p v-if="changes.length" class="text-xs text-muted">{{ one.applies }}</p>
          <UFormField label="Why" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <div class="flex justify-end gap-2">
            <UButton label="Undo changes" color="neutral" variant="ghost" @click="draft = { ...one!.settings }; owner = one!.owner?.now ?? ''; letGo = false; problem = ''" />
            <UButton label="Save" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
          </div>
        </div>

        <section class="space-y-2" aria-label="History">
          <h3 class="text-sm font-medium text-highlighted">History</h3>
          <p v-if="!one.history.length" class="text-sm text-muted">No changes yet: these are the plan's limits.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
            <li v-for="h in one.history" :key="h.id" class="p-3">
              <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”
              <span class="block text-xs text-muted">{{ h.changes.map(c => `${c.label}: ${c.before} → ${c.after}`).join(' · ') }}</span>
            </li>
          </ul>
        </section>
      </div>
    </template>
  </USlideover>
</template>
