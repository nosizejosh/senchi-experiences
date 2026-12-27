<script setup lang="ts">
/**
 * One group of business rules (D267, #650), beside the rule it changes:
 * each field with today's value, its default and its bounds; saving needs
 * two-step sign-in and a reason, and the version read (someone else's save
 * meanwhile is refused). Applies forward only. Server: `GET`/`PUT
 * /api/admin/rules/:group`. With `host` (a host's slug, #658): that host's
 * own values for a host rule, `/api/host/:slug/rules/:group`, beside the
 * platform's, which it follows until its owner saves its own; **Use the
 * platform's** goes back. A group 82Brands sets for each host (`platformOnly`,
 * #730) is read-only to the host. Back office only (Nuxt UI).
 */
import { ruleClockWords, ruleValueWords, type NumberField, type RuleField, type RuleValues } from '../../shared/utils/ruleSettings'

const props = defineProps<{ group: string, host?: string }>()
/** After a save, for a page that shows figures the rules change (Ask Help's cap) */
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
interface Answer { key: string, title: string, inSentence?: string, intro: string, noun: string, applies: string, reviewNote?: string, appliesTo?: string, fields: RuleField[], defaults: RuleValues, settings: RuleValues, updatedAt: string | null, own?: boolean, canEdit?: boolean, platformOnly?: boolean, history: Array<{ id: string, at: string, by: string, reason: string, changes: Array<{ field: string, label: string, before: string, after: string }> }> }
const url = computed(() => props.host ? `/api/host/${props.host}/rules/${props.group}` : `/api/admin/rules/${props.group}`)
const { data: current, refresh, error } = await useFetch<Answer>(url, { key: `admin-rules-${props.host ?? 'platform'}-${props.group}` })
/** A host's page: the platform's values are the "default"; only the owner changes them */
const defaultWord = computed(() => props.host ? (current.value?.platformOnly ? 'Every host' : 'Platform\'s') : 'Default')
const canEdit = computed(() => !props.host || !!current.value?.canEdit)
const draft = ref<RuleValues>({ ...(current.value?.settings ?? {}) })
watch(current, (c) => { if (c) draft.value = { ...c.settings } })

const shown = computed(() => (current.value?.fields ?? []).filter(f => !f.showIf || draft.value[f.showIf.key] === f.showIf.equals))
const changes = computed(() => current.value ? current.value.fields.filter(f => draft.value[f.key] !== current.value!.settings[f.key]) : [])
const numberOf = (f: RuleField) => computed({ get: () => Number(draft.value[f.key]), set: (v: number) => { draft.value[f.key] = Math.round(Number(v)) } })
const numbers = computed(() => Object.fromEntries((current.value?.fields ?? []).filter(f => f.kind === 'number').map(f => [f.key, numberOf(f)])))
const unitLabel = (f: RuleField) => f.kind === 'number' ? ({ hours: 'hours', minutes: 'minutes', days: 'days', months: 'months', percent: '%', count: '', pesewas: 'pesewas', metres: 'metres', km: 'km', kmh: 'km/h', seconds: 'seconds', megabytes: 'MB', time: 'Ghana time', cedis: 'cedis', clock: ':00 (Accra)', basisPoints: 'hundredths of a % (195 is 1.95%)' })[f.unit] : ''
/** A time of day is picked from its steps, "08:00" to "20:00" */
const times = (f: NumberField) => {
  const out: Array<{ label: string, value: number }> = []
  for (let m = f.min; m <= f.max; m += f.step ?? 15) out.push({ label: ruleClockWords(m), value: m })
  return out
}

const showHistory = ref(false)
const reviewing = ref(false)
const reason = ref('')
const busy = ref(false)
async function save() {
  busy.value = true
  try {
    await $fetch(url.value, { method: 'PUT', body: { settings: draft.value, reason: reason.value, basedOn: current.value?.updatedAt ?? null } })
    toast.add({ title: `${current.value?.title ?? 'Rules'} saved`, description: current.value?.appliesTo ?? current.value?.applies })
    reviewing.value = false
    reason.value = ''
    await refresh()
    emit('saved')
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}

/** A host goes back to the platform's (#658) */
const clearing = ref(false)
async function usePlatform() {
  busy.value = true
  try {
    await $fetch(url.value, { method: 'DELETE', body: { reason: reason.value, basedOn: current.value?.updatedAt } })
    toast.add({ title: `${current.value?.title ?? 'Rules'}: the platform's again`, description: current.value?.appliesTo ?? current.value?.applies })
    clearing.value = false
    reason.value = ''
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not changed', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="current" class="space-y-4 rounded-lg border border-default p-4" :aria-label="current.title" :data-rules="current.key">
    <div class="space-y-1">
      <h2 class="text-base font-semibold text-highlighted">{{ current.title }}</h2>
      <p class="max-w-3xl text-sm text-muted">{{ current.intro }}<template v-if="canEdit || !current.platformOnly"> Changes need two-step sign-in and a reason.</template></p>
      <p v-if="host && current.platformOnly" class="text-sm" data-rules-own>
        <UBadge :label="current.own ? 'For this host' : 'As for every host'" :color="current.own ? 'primary' : 'neutral'" variant="subtle" />
        <span class="ml-2 text-muted">{{ canEdit ? (current.own ? 'Set for this host; what every other host has is under each.' : 'This host follows what every host has until you save its own.') : 'Set by 82Brands. Ask us if something looks wrong.' }}</span>
      </p>
      <p v-else-if="host" class="text-sm" data-rules-own>
        <UBadge :label="current.own ? 'Your own' : 'The platform\'s'" :color="current.own ? 'primary' : 'neutral'" variant="subtle" />
        <span class="ml-2 text-muted">{{ current.own ? 'These are yours: the platform\'s are shown under each.' : 'You follow the platform\'s until your owner saves your own.' }}<template v-if="!canEdit"> Only the owner can change them.</template></span>
      </p>
    </div>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
      <UFormField v-for="f in shown" :key="f.key" :label="f.label" :help="f.help" :name="f.key">
        <USelect v-if="f.kind === 'choice'" :disabled="!canEdit" :model-value="String(draft[f.key])" :items="f.options.map(o => ({ label: o.disabled ? `${o.label} (${o.disabled})` : o.label, value: o.value, disabled: !!o.disabled }))" class="w-full" @update:model-value="(v: string) => { draft[f.key] = v }" />
        <div v-else-if="f.unit === 'time'" class="flex items-center gap-2">
          <USelect v-model="numbers[f.key]!.value" :items="times(f)" class="w-32" />
          <span class="text-sm text-muted">{{ unitLabel(f) }}</span>
        </div>
        <div v-else class="flex items-center gap-2">
          <UInputNumber v-model="numbers[f.key]!.value" :min="f.min" :max="f.max" :step="f.step ?? 1" :step-snapping="false" :disabled="!canEdit" />
          <span class="text-sm text-muted">{{ unitLabel(f) }}</span>
        </div>
        <p class="mt-1 text-xs text-muted">{{ defaultWord }} {{ ruleValueWords(f, current.defaults[f.key]) }}<template v-if="f.kind === 'number'"> · {{ ruleValueWords(f, f.min) }} to {{ ruleValueWords(f, f.max) }}{{ f.step && f.step > 1 && f.unit !== 'time' ? `, in steps of ${ruleValueWords(f, f.step)}` : '' }}</template></p>
      </UFormField>
    </div>
    <div v-if="canEdit" class="flex flex-wrap items-center gap-2">
      <UButton label="Review and save" :disabled="!changes.length" @click="reason = ''; reviewing = true" />
      <UButton v-if="host && current.own" label="Use the platform's" color="neutral" variant="outline" @click="reason = ''; clearing = true" />
      <UButton v-if="changes.length" label="Undo changes" color="neutral" variant="ghost" @click="draft = { ...current!.settings }" />
      <span class="text-xs text-muted">{{ changes.length ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} not saved` : 'Nothing changed' }}</span>
    </div>
    <div v-if="canEdit || !current.platformOnly" class="text-sm">
      <UButton :label="showHistory ? 'Hide history' : `History (${current.history.length})`" color="neutral" variant="link" class="px-0" :aria-expanded="showHistory" @click="showHistory = !showHistory" />
      <template v-if="showHistory">
        <p v-if="!current.history.length" class="mt-2 text-muted">{{ host ? 'No changes yet: these are the platform\'s.' : 'No changes yet: these are the defaults.' }}</p>
        <ul v-else class="mt-2 divide-y divide-default rounded-lg border border-default">
          <li v-for="h in current.history" :key="h.id" class="p-3">
            <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”
            <span class="block text-xs text-muted">{{ h.changes.map(c => `${c.label}: ${c.before} → ${c.after}`).join(' · ') }}</span>
          </li>
        </ul>
      </template>
    </div>

    <UModal :open="reviewing" :title="`Save ${current.inSentence ?? current.noun}?`" :description="current.appliesTo ?? current.applies" @update:open="v => reviewing = v">
      <template #body>
        <p v-if="current.reviewNote" class="mb-3 rounded-md bg-warning/10 p-2 text-sm text-warning" data-review-note>{{ current.reviewNote }}</p>
        <ul class="mb-3 space-y-1 text-sm">
          <li v-for="f in changes" :key="f.key">{{ f.label }}: {{ ruleValueWords(f, current.settings[f.key]) }} → <b>{{ ruleValueWords(f, draft[f.key]) }}</b></li>
        </ul>
        <UFormField label="Why" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep editing" color="neutral" variant="ghost" @click="reviewing = false" />
          <UButton label="Save" :disabled="reason.trim().length < 3" :loading="busy" @click="save" />
        </div>
      </template>
    </UModal>
    <UModal :open="clearing" :title="`Use the platform's ${current.inSentence ?? current.title.toLowerCase()}?`" :description="current.appliesTo ?? current.applies" @update:open="v => clearing = v">
      <template #body>
        <ul class="mb-3 space-y-1 text-sm">
          <li v-for="f in current.fields.filter(x => current!.settings[x.key] !== current!.defaults[x.key])" :key="f.key">{{ f.label }}: {{ ruleValueWords(f, current.settings[f.key]) }} → <b>{{ ruleValueWords(f, current.defaults[f.key]) }}</b></li>
        </ul>
        <UFormField label="Why" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep mine" color="neutral" variant="ghost" @click="clearing = false" />
          <UButton label="Use the platform's" :disabled="reason.trim().length < 3" :loading="busy" @click="usePlatform" />
        </div>
      </template>
    </UModal>
  </section>
  <p v-else-if="error" class="text-sm text-error">Couldn't load these rules: {{ error.statusMessage ?? error.message }}</p>
</template>
