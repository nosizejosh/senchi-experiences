<script setup lang="ts">
/**
 * Ask Help in System → Concierge (#666, D269): the switch, this month against
 * Ask Help's own cap, its settings (D267: cap, alert, a person's daily
 * questions, who is offered it; two-step sign-in and a reason to change) and
 * the last 30 days' questions, unanswered ones first to show where the manual
 * is thin. Loading the list is recorded in the audit log.
 */
import type { AskHelpSettings } from '../../../shared/utils/askHelp'

interface Answer {
  status: { enabled: boolean, keySet: boolean, provider: string, providerName: string, model: string, standIn: boolean }
  settings: AskHelpSettings
  labels: Record<keyof AskHelpSettings, string>
  bounds: Record<'capCedis' | 'alertPercent' | 'perPersonPerDay', [number, number, string]>
  updatedAt: string | null
  history: Array<{ id: string, at: string, by: string, reason: string, changes: string[] }>
  month: { month: string, spentPesewas: number, capPesewas: number, state: 'ok' | 'near' | 'over', questions: number, answered: number, notCovered: number, errors: number }
  questions: Array<{ id: string, readers: string[], question: string, outcome: 'answered' | 'not_covered' | 'error', sources: Array<{ page: string, heading: string }>, sectionsSent: number, costPesewas: number, askedAt: string }>
}

const toast = useToast()
const { data, refresh, error } = await useFetch<Answer>('/api/admin/ask-help', { key: 'admin-ask-help' })

const OUTCOMES = { answered: 'Answered', not_covered: 'Not in the manual', error: 'Failed' } as const
const cedis = (p: number) => formatCedis(p) ?? 'GH₵0'
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const percent = computed(() => data.value && data.value.month.capPesewas ? Math.min(100, Math.round(data.value.month.spentPesewas / data.value.month.capPesewas * 100)) : (data.value ? 100 : 0))
const on = computed(() => !!data.value && data.value.status.enabled && data.value.status.keySet && data.value.month.state !== 'over')

const thinOnly = ref(true)
const shown = computed(() => (data.value?.questions ?? []).filter(q => !thinOnly.value || q.outcome !== 'answered'))

/* The settings: edit, review, save with a reason */
const draft = ref<AskHelpSettings | null>(null)
watch(() => data.value?.settings, (s) => { if (s) draft.value = { ...s } }, { immediate: true })
const NUMBERS = ['capCedis', 'alertPercent', 'perPersonPerDay'] as const
const FLAGS = ['testers', 'hosts', 'partners'] as const
const STEP = { capCedis: 50, alertPercent: 5, perPersonPerDay: 5 }
const KEYS = [...NUMBERS, ...FLAGS]
const show = (v: number | boolean) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v))
const changes = computed(() => data.value && draft.value ? KEYS.filter(k => draft.value![k] !== data.value!.settings[k]).map(k => ({ k, before: show(data.value!.settings[k]), after: show(draft.value![k]) })) : [])
const reviewing = ref(false)
const reason = ref('')
const busy = ref(false)
async function save() {
  busy.value = true
  try {
    await $fetch('/api/admin/ask-help', { method: 'PUT', body: { settings: draft.value, reason: reason.value, basedOn: data.value?.updatedAt ?? null } })
    toast.add({ title: 'Ask Help settings saved', description: 'They apply within 15 seconds.' })
    reviewing.value = false
    reason.value = ''
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="space-y-4 border-t border-default pt-6" aria-labelledby="ask-help-admin">
    <div class="space-y-1">
      <div class="flex flex-wrap items-center gap-2">
        <h2 id="ask-help-admin" class="text-lg font-semibold text-highlighted">Ask Help</h2>
        <UBadge v-if="data" :color="on ? 'success' : 'neutral'" variant="subtle" :label="on ? 'On' : 'Off'" />
      </div>
      <p class="max-w-3xl text-sm text-muted">
        "Ask how to do something" at the top of Help, for the people offered it below and sys-admins (D269). It answers only from the manual sections the person may read, links each one, and says when the manual doesn't cover the question. It uses the concierge's provider, key and rates, with its own cap from 82Brands profit.
      </p>
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="Ask Help's figures didn't load" :description="error.statusMessage || 'Try again in a moment.'" />

    <template v-else-if="data && draft">
      <UCard>
        <div class="space-y-1 text-sm">
          <p><b>{{ data.status.providerName }}</b> · <span class="font-mono">{{ data.status.model }}</span> · key {{ data.status.keySet ? 'set' : 'not set' }} · switch {{ data.status.enabled ? 'on' : 'off' }}<template v-if="data.status.standIn"> · <b>stand-in model (tests)</b></template></p>
          <p class="text-muted">Turn it on in Railway with <span class="font-mono">NUXT_HELP_ASK_ENABLED=true</span>; it uses the concierge's <span class="font-mono">NUXT_CONCIERGE_API_KEY</span>. At the cap it stops until the 1st and Help's search stays.</p>
        </div>
      </UCard>

      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <UCard>
          <p class="text-xs font-semibold text-muted">Spent this month</p>
          <p class="text-2xl font-bold">{{ cedis(data.month.spentPesewas) }}</p>
          <p class="text-xs text-muted">of {{ cedis(data.month.capPesewas) }} · {{ percent }}%</p>
          <UProgress :model-value="percent" class="mt-2" :color="data.month.state === 'over' ? 'error' : data.month.state === 'near' ? 'warning' : 'primary'" :aria-label="`${percent}% of Ask Help's cap`" />
        </UCard>
        <UCard>
          <p class="text-xs font-semibold text-muted">Questions</p>
          <p class="text-2xl font-bold">{{ data.month.questions }}</p>
          <p class="text-xs text-muted">this month</p>
        </UCard>
        <UCard>
          <p class="text-xs font-semibold text-muted">Answered from the manual</p>
          <p class="text-2xl font-bold">{{ data.month.answered }}</p>
          <p class="text-xs text-muted">{{ data.month.errors }} failed</p>
        </UCard>
        <UCard>
          <p class="text-xs font-semibold text-muted">Not in the manual</p>
          <p class="text-2xl font-bold">{{ data.month.notCovered }}</p>
          <p class="text-xs text-muted">Where the manual is thin: see below</p>
        </UCard>
      </div>

      <div class="space-y-3 rounded-lg border border-default p-4">
        <h3 class="text-sm font-semibold text-highlighted">Settings</h3>
        <div class="grid gap-3 sm:grid-cols-3">
          <UFormField v-for="k in NUMBERS" :key="k" :label="data.labels[k]" :help="data.bounds[k][2]">
            <UInputNumber v-model="draft[k]" :min="data.bounds[k][0]" :max="data.bounds[k][1]" :step="STEP[k]" class="w-full" />
          </UFormField>
        </div>
        <div class="flex flex-wrap gap-6">
          <USwitch v-for="k in FLAGS" :key="k" v-model="draft[k]" :label="data.labels[k]" />
          <USwitch :model-value="false" disabled label="Offered to guests" description="Not until the lawyer's answer on the AI provider covers it (D239)" />
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton label="Review and save" :disabled="!changes.length" @click="reason = ''; reviewing = true" />
          <UButton v-if="changes.length" label="Undo changes" color="neutral" variant="ghost" @click="draft = { ...data.settings }" />
          <span class="text-xs text-muted">Saving needs two-step sign-in and a reason. Sys-admins can always ask.</span>
        </div>
        <ul v-if="data.history.length" class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="h in data.history" :key="h.id" class="p-3">
            <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”
            <span class="block text-xs text-muted">{{ h.changes.join(' · ') }}</span>
          </li>
        </ul>
      </div>

      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="text-sm font-semibold text-highlighted">Questions, last 30 days</h3>
          <USwitch v-model="thinOnly" label="Only those the manual didn't answer" />
        </div>
        <p class="text-sm text-muted">People's own words, with phone numbers, emails and codes taken out; kept 30 days, then deleted. Opening this list is recorded in the audit log. Add what's missing to the manual by pull request.</p>
        <p v-if="!shown.length" class="text-sm text-muted">{{ thinOnly ? 'Nothing unanswered.' : 'No questions yet.' }}</p>
        <div v-else class="overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Ask Help questions in the last 30 days">
          <table class="w-full text-sm">
            <thead class="text-left text-muted">
              <tr><th class="p-2">Asked</th><th class="p-2">Question</th><th class="p-2">Who</th><th class="p-2">Outcome</th><th class="p-2">Sections used</th><th class="p-2">Cost</th></tr>
            </thead>
            <tbody>
              <tr v-for="q in shown" :key="q.id" class="border-t border-default align-top">
                <td class="whitespace-nowrap p-2">{{ when(q.askedAt) }}</td>
                <td class="p-2 break-words">{{ q.question }}</td>
                <td class="p-2">{{ q.readers.join(', ') }}</td>
                <td class="p-2">{{ OUTCOMES[q.outcome] ?? q.outcome }}</td>
                <td class="p-2 text-xs text-muted">{{ q.sources.map(s => s.heading).join(' · ') || (q.sectionsSent ? `${q.sectionsSent} sent, none used` : 'Search found none') }}</td>
                <td class="p-2">{{ cedis(q.costPesewas) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <UModal :open="reviewing" title="Save the Ask Help settings?" description="They apply within 15 seconds." @update:open="v => reviewing = v">
      <template #body>
        <ul class="mb-3 space-y-1 text-sm">
          <li v-for="c in changes" :key="c.k">{{ data?.labels[c.k] }}: {{ c.before }} → <b>{{ c.after }}</b></li>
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
  </section>
</template>
