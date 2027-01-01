<script setup lang="ts">
/**
 * System → Concierge (#61, D251): whether the AI concierge is on for guests
 * and why not, this month's spend against the cap, the cap and the rates it is
 * counted at (two-step sign-in and a reason to change), and the conversations
 * kept (System → Guests and data says how long); then Ask Help's own switch, cap, settings and questions
 * (#666, D269, `AdminAskHelpCard`). Sys-admins only (server middleware refuses everyone else,
 * D27; the API checks again). Reading a conversation is audited.
 */
import type { ConciergeSettings } from '../../../../../shared/utils/concierge'

interface Answer {
  status: { on: boolean, why: 'switch' | 'key' | 'cap' | null, enabled: boolean, keySet: boolean, provider: string, providerName: string, model: string, standIn: boolean }
  keepDays: number
  whatsappKeepDays: number
  settings: ConciergeSettings
  labels: Record<keyof ConciergeSettings, string>
  updatedAt: string | null
  history: Array<{ id: string, at: string, by: string, reason: string, changes: string[] }>
  month: { month: string, spentPesewas: number, capPesewas: number, state: 'ok' | 'near' | 'over', conversations: number, turns: number, modelCalls: number, inputTokens: number, cachedTokens: number, outputTokens: number, fallbacks: number, outcomes: Record<string, number> }
  conversations: Array<{ id: string, theme: string, turns: number, outcome: string, costPesewas: number, model: string, startedAt: string, lastAt: string }>
}
interface Transcript { id: string, theme: string, turns: number, outcome: string, model: string, startedAt: string, messages: Array<{ from: 'guest' | 'concierge' | 'tool', text: string, tool?: string, at: string }> }

const toast = useToast()
const { data, refresh, pending, error } = await useFetch<Answer>('/api/admin/concierge', { key: 'admin-concierge' })

const OUTCOMES: Record<string, string> = { open: 'Still open', plan_changed: 'Changed the plan', plan_link: 'Gave a plan link', person: 'Asked for a person', english_only: 'English only', limit: 'Hit the limit', cap: 'Over the cap', error: 'Fell back to the planner' }
const WHY: Record<string, string> = { switch: 'NUXT_CONCIERGE_ENABLED isn\'t true, so guests get the planner as before.', key: 'There is no NUXT_CONCIERGE_API_KEY, so guests get the planner as before.', cap: 'This month\'s spend reached the cap: guests get the planner without the chat until the 1st, or until the cap is raised.' }
const cedis = (p: number) => formatCedis(p) ?? 'GH₵0'
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const percent = computed(() => data.value && data.value.month.capPesewas ? Math.min(100, Math.round(data.value.month.spentPesewas / data.value.month.capPesewas * 100)) : 0)
const monthName = computed(() => data.value ? new Date(`${data.value.month.month}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }) : '')

/* The settings: edit, review, save with a reason */
const draft = ref<ConciergeSettings | null>(null)
watch(() => data.value?.settings, (s) => { if (s) draft.value = { ...s } }, { immediate: true })
const KEYS: Array<keyof ConciergeSettings> = ['capCedis', 'alertPercent', 'inputUsdPerMillion', 'cachedUsdPerMillion', 'outputUsdPerMillion', 'whatsappUsdPerMessage', 'usdToCedis']
const WHOLE: Array<keyof ConciergeSettings> = ['capCedis', 'alertPercent']
const STEP: Record<keyof ConciergeSettings, number> = { capCedis: 50, alertPercent: 5, inputUsdPerMillion: 0.01, cachedUsdPerMillion: 0.01, outputUsdPerMillion: 0.01, whatsappUsdPerMessage: 0.001, usdToCedis: 0.01 }
const changes = computed(() => data.value && draft.value ? KEYS.filter(k => draft.value![k] !== data.value!.settings[k]).map(k => ({ k, before: data.value!.settings[k], after: draft.value![k] })) : [])
const reviewing = ref(false)
const reason = ref('')
const busy = ref(false)
async function save() {
  busy.value = true
  try {
    await $fetch('/api/admin/concierge', { method: 'PUT', body: { settings: draft.value, reason: reason.value, basedOn: data.value?.updatedAt ?? null } })
    toast.add({ title: 'Concierge settings saved', description: 'The cap and rates apply from the next message.' })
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

/* One conversation, read on request (audited) */
const open = ref<Transcript | null>(null)
async function read(id: string) {
  try {
    open.value = await $fetch<Transcript>(`/api/admin/concierge/${id}`)
  }
  catch {
    toast.add({ title: 'That conversation didn\'t load', description: 'It may have been deleted since: conversations are kept only for a while.', color: 'error' })
  }
}
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="text-xl font-semibold text-highlighted">Concierge</h1>
          <UBadge v-if="data" :color="data.status.on ? 'success' : 'neutral'" variant="subtle" :label="data.status.on ? 'On for guests' : 'Off for guests'" />
        </div>
        <p class="max-w-3xl text-sm text-muted">
          The AI concierge in the planner's talk bar (D248). It only talks: every price comes from the quote engine and guests book and pay in the planner. Paid from 82Brands profit, never Senchi building money (D239).
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The concierge's figures didn't load" :description="error.statusMessage || 'Try again in a moment.'" />

    <template v-else-if="data && draft">
      <UCard>
        <div class="space-y-1 text-sm">
          <p><b>{{ data.status.providerName }}</b> · <span class="font-mono">{{ data.status.model }}</span> · key {{ data.status.keySet ? 'set' : 'not set' }} · switch {{ data.status.enabled ? 'on' : 'off' }}<template v-if="data.status.standIn"> · <b>stand-in model (tests)</b></template></p>
          <p v-if="!data.status.on && data.status.why" class="text-muted">{{ WHY[data.status.why] }}</p>
          <p class="text-muted">Turn it on in Railway: <span class="font-mono">NUXT_CONCIERGE_ENABLED=true</span> and <span class="font-mono">NUXT_CONCIERGE_API_KEY</span>, only once the model test has passed for this model (D252, docs/concierge/model-test.md).</p>
        </div>
      </UCard>

      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <UCard>
          <p class="text-xs font-semibold text-muted">Spent in {{ monthName }}</p>
          <p class="text-2xl font-bold">{{ cedis(data.month.spentPesewas) }}</p>
          <p class="text-xs text-muted">of {{ cedis(data.month.capPesewas) }} · {{ percent }}%</p>
          <UProgress :model-value="percent" class="mt-2" :color="data.month.state === 'over' ? 'error' : data.month.state === 'near' ? 'warning' : 'primary'" :aria-label="`${percent}% of the cap`" />
        </UCard>
        <UCard>
          <p class="text-xs font-semibold text-muted">Conversations</p>
          <p class="text-2xl font-bold">{{ data.month.conversations }}</p>
          <p class="text-xs text-muted">{{ data.month.turns }} guest messages, {{ data.month.modelCalls }} model calls</p>
        </UCard>
        <UCard>
          <p class="text-xs font-semibold text-muted">Changed a plan or gave a link</p>
          <p class="text-2xl font-bold">{{ (data.month.outcomes.plan_changed ?? 0) + (data.month.outcomes.plan_link ?? 0) }}</p>
          <p class="text-xs text-muted">{{ data.month.outcomes.person ?? 0 }} asked for a person</p>
        </UCard>
        <UCard>
          <p class="text-xs font-semibold text-muted">Fell back to the planner</p>
          <p class="text-2xl font-bold">{{ data.month.fallbacks }}</p>
          <p class="text-xs text-muted">The provider failed or took longer than the limit below</p>
        </UCard>
      </div>

      <section class="space-y-3 rounded-lg border border-default p-4" aria-labelledby="concierge-budget">
        <h2 id="concierge-budget" class="text-sm font-semibold text-highlighted">Budget and rates</h2>
        <p class="max-w-3xl text-sm text-muted">At {{ draft.alertPercent }}% of the cap the attention emails get one note; at the cap, guests get the planner without the chat until the 1st. The rates are the model's prices: change them with the model.</p>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <UFormField v-for="k in KEYS" :key="k" :label="data.labels[k]" :help="WHOLE.includes(k) ? 'Whole numbers' : undefined">
            <UInputNumber v-model="draft[k]" :min="0" :step="STEP[k]" :step-snapping="false" :format-options="{ maximumFractionDigits: 6 }" class="w-full" />
          </UFormField>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UButton label="Review and save" :disabled="!changes.length" @click="reason = ''; reviewing = true" />
          <UButton v-if="changes.length" label="Undo changes" color="neutral" variant="ghost" @click="draft = { ...data.settings }" />
          <span class="text-xs text-muted">Saving needs two-step sign-in and a reason.</span>
        </div>
        <ul v-if="data.history.length" class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="h in data.history" :key="h.id" class="p-3">
            <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”
            <span class="block text-xs text-muted">{{ h.changes.join(' · ') }}</span>
          </li>
        </ul>
      </section>

      <!-- The limits on one guest and one answer, beside the cap they protect (#665, D277) -->
      <AdminRuleSettings group="concierge_limits" />

      <section class="space-y-2" aria-labelledby="concierge-recent">
        <h2 id="concierge-recent" class="text-sm font-semibold text-highlighted">Conversations kept</h2>
        <p class="text-sm text-muted">Kept {{ data.keepDays }} {{ data.keepDays === 1 ? 'day' : 'days' }} from the last message (System → Guests and data; ones begun before a change keep theirs)<template v-if="data.whatsappKeepDays < data.keepDays">, but {{ data.whatsappKeepDays }} from WhatsApp, where a conversation goes with its chat</template>, with phone numbers, emails, codes and the names we can tell already taken out, then deleted. Reading one is recorded in the audit log.</p>
        <p v-if="!data.conversations.length" class="text-sm text-muted">No conversations yet.</p>
        <div v-else class="overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Conversations kept">
          <table class="w-full text-sm">
            <thead class="text-left text-muted">
              <tr><th class="p-2">Last message</th><th class="p-2">Occasion</th><th class="p-2">Messages</th><th class="p-2">How it ended</th><th class="p-2">Cost</th><th class="p-2"><span class="sr-only">Read</span></th></tr>
            </thead>
            <tbody>
              <tr v-for="c in data.conversations" :key="c.id" class="border-t border-default">
                <td class="p-2">{{ when(c.lastAt) }}</td>
                <td class="p-2">{{ c.theme }}</td>
                <td class="p-2">{{ c.turns }}</td>
                <td class="p-2">{{ OUTCOMES[c.outcome] ?? c.outcome }}</td>
                <td class="p-2">{{ cedis(c.costPesewas) }}</td>
                <td class="p-2"><UButton size="xs" color="neutral" variant="outline" label="Read" @click="read(c.id)" /></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <!-- Ask Help in the manual (#666, D269): the same provider and rates, its own cap -->
    <AdminAskHelpCard />

    <UModal :open="reviewing" title="Save the concierge settings?" description="They apply from the next guest message." @update:open="v => reviewing = v">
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

    <UModal :open="!!open" :title="open ? `${open.theme}, ${when(open.startedAt)}` : ''" :description="open ? `${open.turns} messages · ${OUTCOMES[open.outcome] ?? open.outcome} · ${open.model}` : ''" @update:open="v => { if (!v) open = null }">
      <template #body>
        <ol v-if="open" class="space-y-2 text-sm">
          <li v-for="(m, i) in open.messages" :key="i" :class="m.from === 'guest' ? 'font-medium' : m.from === 'tool' ? 'font-mono text-xs text-muted' : ''">
            <span class="text-xs uppercase text-muted">{{ m.from === 'tool' ? `tool · ${m.tool}` : m.from }}</span>
            <p class="whitespace-pre-wrap break-words">{{ m.text }}</p>
            <CorrectiveWrongAnswer v-if="m.from === 'concierge'" :conversation="open.id" :message="i" />
          </li>
        </ol>
      </template>
    </UModal>
  </div>
</template>
