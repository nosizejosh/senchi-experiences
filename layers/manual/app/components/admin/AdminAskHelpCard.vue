<script setup lang="ts">
/**
 * Ask Help in System → Concierge (#666, D269): the switch, this month against
 * Ask Help's own cap, its settings (`<AdminRuleSettings group="ask_help">`,
 * D267, D275: cap, alert, a person's daily questions, who is offered it) and
 * the last 30 days' questions, unanswered ones first to show where the manual
 * is thin. Loading the list is recorded in the audit log.
 */
interface Answer {
  status: { enabled: boolean, keySet: boolean, provider: string, providerName: string, model: string, standIn: boolean }
  month: { month: string, spentPesewas: number, capPesewas: number, state: 'ok' | 'near' | 'over', questions: number, answered: number, notCovered: number, errors: number }
  questions: Array<{ id: string, readers: string[], question: string, outcome: 'answered' | 'not_covered' | 'error', sources: Array<{ page: string, heading: string }>, sectionsSent: number, costPesewas: number, askedAt: string }>
}

const { data, refresh, error } = await useFetch<Answer>('/api/admin/ask-help', { key: 'admin-ask-help' })

const OUTCOMES = { answered: 'Answered', not_covered: 'Not in the manual', error: 'Failed' } as const
const cedis = (p: number) => formatCedis(p) ?? 'GH₵0'
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const percent = computed(() => data.value && data.value.month.capPesewas ? Math.min(100, Math.round(data.value.month.spentPesewas / data.value.month.capPesewas * 100)) : (data.value ? 100 : 0))
const on = computed(() => !!data.value && data.value.status.enabled && data.value.status.keySet && data.value.month.state !== 'over')

const thinOnly = ref(true)
const shown = computed(() => (data.value?.questions ?? []).filter(q => !thinOnly.value || q.outcome !== 'answered'))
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

    <template v-else-if="data">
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

      <AdminRuleSettings group="ask_help" @saved="refresh()" />
      <p class="text-xs text-muted">Not offered to guests until the lawyer's answer on the AI provider covers it (D239).</p>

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

  </section>
</template>
