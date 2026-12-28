<script setup lang="ts">
/**
 * System → Costs and cash (#1091, D432): what the money rules need and the app
 * can't know, typed or from a CSV: fixed costs by month and line, the bank and
 * Paystack balances, and what each channel spent each day. What nobody has
 * entered is said to be missing, never taken as 0. Sys-admins only (server
 * middleware and the API both check).
 */
import { CASH_ACCOUNTS, COST_LINES, type EntryKind, type EntryRow } from '../../../../../shared/measures/entries'

interface Page { today: string, costs: EntryRow[], cash: EntryRow[], spend: EntryRow[], ended: EntryRow[], more: boolean, channels: string[], missing: { costs: Array<{ month: string, lines: string[] }>, cash: string[], cashBeside: string | null, cashDays: number, spend: Array<{ channel: string, campaign: string, days: string[] }>, noAds: boolean } }
const all = ref<'1' | undefined>()
const { data, refresh, pending, error } = await useFetch<Page>('/api/admin/rule-entries', { key: 'admin-rule-entries', query: { all }, watch: [all] })
const toast = useToast()

const cedis = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
/** As it would be typed: 1234.50 */
const typed = (p: number) => p % 100 ? (p / 100).toFixed(2) : String(p / 100)
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthWords = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const lineWords = (l: string) => (COST_LINES as Record<string, string>)[l] ?? (CASH_ACCOUNTS as Record<string, string>)[l] ?? l
const when = (iso: string) => iso.slice(0, 16).replace('T', ' ')

const tabs = [{ value: 'cost', label: 'Fixed costs' }, { value: 'cash', label: 'Cash' }, { value: 'spend', label: 'Ad spend' }]
const tab = ref<EntryKind>('cost')

// Fixed costs: a month at a time, every line, 0 for none
const lastMonth = computed(() => { const [y, m] = (data.value?.today ?? '2027-01-01').split('-').map(Number) as [number, number]; return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7) })
const month = ref(data.value?.missing.costs[0]?.month ?? lastMonth.value)
const costs = ref<Record<string, string>>({})
/** What each line showed when it was filled in, so only what someone typed over is sent, and only over what they saw */
const shown = ref<Record<string, { text: string, id: string | null }>>({})
const ofMonth = (m: string) => (data.value?.costs ?? []).filter(r => r.day.startsWith(m))
const fill = () => {
  shown.value = Object.fromEntries(Object.keys(COST_LINES).map((l) => { const had = ofMonth(month.value).find(r => r.line === l); return [l, { text: had ? typed(had.amountPesewas) : '', id: had?.id ?? null }] }))
  costs.value = Object.fromEntries(Object.entries(shown.value).map(([l, s]) => [l, s.text]))
}
const changed = computed(() => Object.entries(costs.value).filter(([l, v]) => v.trim() && v.trim() !== shown.value[l]?.text))
watch(month, fill, { immediate: true })
const months = computed(() => [...new Set((data.value?.costs ?? []).map(r => r.day.slice(0, 7)))])
const total = (rows: EntryRow[]) => rows.reduce((n, r) => n + r.amountPesewas, 0)

const cash = ref({ day: data.value?.today ?? '', bank: '', paystack: '' })
const spend = ref({ day: data.value?.today ?? '', line: '', campaign: '', amount: '' })

const busy = ref(false)
const problem = ref('')
watch(tab, () => { problem.value = '' })
async function save(entries: Array<{ kind: EntryKind, day: string, line: string, campaign?: string, amount: string, basedOn?: string | null }>) {
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<{ added: number, corrected: number, same: number }>('/api/admin/rule-entries', { method: 'PUT', body: { entries } })
    toast.add({ title: r.added || r.corrected ? 'Saved' : 'Nothing changed', description: r.added || r.corrected ? `${r.added} new, ${r.corrected} corrected. The rules count it from tomorrow morning.` : 'That is what was here.', color: 'success' })
    await refresh()
    return true
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That didn\'t save. Try again.'
    return false
  }
  finally {
    busy.value = false
  }
}
/** Only the lines someone typed over: an empty one stays missing, and one left alone is left to whoever puts it right */
async function saveCosts() {
  const entries = changed.value.map(([line, amount]) => ({ kind: 'cost' as const, day: `${month.value}-01`, line, amount, basedOn: shown.value[line]!.id }))
  if (await save(entries)) fill()
}
async function saveCash() {
  const entries = (['bank', 'paystack'] as const).map(line => ({ kind: 'cash' as const, day: cash.value.day, line, amount: cash.value[line] }))
  if (await save(entries)) cash.value = { ...cash.value, bank: '', paystack: '' }
}
async function saveSpend() {
  if (await save([{ kind: 'spend', ...spend.value }])) spend.value = { ...spend.value, amount: '' }
}

const off = ref<EntryRow | null>(null)
async function takeOff() {
  if (!off.value) return
  busy.value = true
  try {
    await $fetch(`/api/admin/rule-entries/${off.value.id}`, { method: 'DELETE' })
    toast.add({ title: 'Taken off', description: 'It counts as missing until someone enters it again.' })
    off.value = null
    await refresh()
    fill()
  }
  catch (e) {
    toast.add({ title: 'Not taken off', description: (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
const what = (r: EntryRow) => r.kind === 'cost' ? `${lineWords(r.line)}, ${monthWords(r.day.slice(0, 7))}` : r.kind === 'cash' ? `${lineWords(r.line)}, ${dayWords(r.day)}` : `${r.line}${r.campaign ? ` · ${r.campaign}` : ''}, ${dayWords(r.day)}`

/** Days in a row as one: "12 to 14 Dec 2026" */
function daySpans(days: string[]): string {
  const spans: Array<[string, string]> = []
  for (const d of days) {
    const last = spans.at(-1)
    if (last && Date.parse(d) - Date.parse(last[1]) === 86_400_000) last[1] = d
    else spans.push([d, d])
  }
  return spans.map(([a, b]) => a === b ? dayWords(a) : `${dayWords(a)} to ${dayWords(b)}`).join(', ')
}
const missing = computed(() => {
  const m = data.value?.missing
  if (!m) return []
  return [
    ...m.costs.map(c => `${monthWords(c.month)}: ${c.lines.length === Object.keys(COST_LINES).length ? 'no costs entered' : c.lines.map(lineWords).join(', ')}`),
    ...(m.cash.length ? [`${m.cash.map(lineWords).join(' and ')}: ${m.cashBeside ? `no balance for ${dayWords(m.cashBeside)}, when the other was entered` : `no balance in the last ${m.cashDays} days`}`] : []),
    ...m.spend.map(s => `Ads on ${s.channel}${s.campaign ? `, ${s.campaign}` : ''}: ${daySpans(s.days)}`)
  ]
})
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Costs and cash</h1>
        <p class="max-w-3xl text-sm text-muted">
          What the money rules need and the app can't know: fixed costs and ads (R2, R8) and cash (R3). A figure nobody has entered is missing, never 0: type 0 where there was none.
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <section v-if="missing.length" class="space-y-1 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm" aria-label="Missing" data-missing>
        <h2 class="font-medium text-highlighted">Missing</h2>
        <ul class="list-disc pl-5"><li v-for="m in missing" :key="m">{{ m }}</li></ul>
      </section>
      <p v-else class="text-sm text-muted" data-missing-none>Nothing is missing.</p>

      <UTabs v-model="tab" :items="tabs" :content="false" class="w-full sm:w-fit" />

      <section v-if="tab === 'cost'" class="space-y-4" aria-label="Fixed costs">
        <form class="space-y-3 rounded-lg border border-default p-4" @submit.prevent="saveCosts">
          <UFormField label="Month"><UInput v-model="month" type="month" :max="data.today.slice(0, 7)" class="w-full sm:w-48" /></UFormField>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <UFormField v-for="(label, key) in COST_LINES" :key="key" :label="label"><UInput v-model="costs[key]" inputmode="decimal" autocomplete="off" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput></UFormField>
          </div>
          <p class="text-xs text-muted">A month counts once every line has an amount, 0 included. Ads go under Ad spend, not here: they count as a cost from there.</p>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <UButton type="submit" label="Save the month" :loading="busy" :disabled="!month || !changed.length" />
        </form>
        <RuleEntryCsv kind="cost" example="2027-03,tools,850.00" @saved="refresh().then(fill)" />
        <div v-if="months.length" class="overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Fixed costs by month">
          <table class="w-full text-sm">
            <thead><tr class="border-b border-default text-left text-muted"><th class="p-2 font-medium" scope="col">Month</th><th v-for="(label, key) in COST_LINES" :key="key" class="p-2 text-right font-medium" scope="col">{{ label }}</th><th class="p-2 text-right font-medium" scope="col">Total</th><th class="p-2 font-medium" scope="col">Entered</th></tr></thead>
            <tbody>
              <tr v-for="m in months" :key="m" class="border-b border-default last:border-0" :data-month="m">
                <th class="whitespace-nowrap p-2 text-left font-medium" scope="row"><UButton :label="monthWords(m)" variant="link" class="p-0" @click="month = m" /></th>
                <td v-for="(label, key) in COST_LINES" :key="key" class="whitespace-nowrap p-2 text-right">
                  <template v-for="r in ofMonth(m).filter(x => x.line === key)" :key="r.id">{{ cedis(r.amountPesewas) }}</template>
                  <span v-if="!ofMonth(m).some(x => x.line === key)" class="text-warning">Missing</span>
                </td>
                <td class="whitespace-nowrap p-2 text-right font-medium">{{ cedis(total(ofMonth(m))) }}</td>
                <td class="whitespace-nowrap p-2 text-xs text-muted">{{ [...new Set(ofMonth(m).map(r => r.by))].join(', ') }} · {{ when(ofMonth(m).map(r => r.enteredAt).sort().at(-1)!) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <section v-if="month && ofMonth(month).length" class="space-y-2" :aria-label="`${monthWords(month)} as entered`">
          <h2 class="text-sm font-medium text-highlighted">{{ monthWords(month) }} as entered</h2>
          <RuleEntryList :rows="ofMonth(month)" :what="what" :amount="cedis" none="" @off="(r: EntryRow) => { off = r }" />
        </section>
      </section>

      <section v-else-if="tab === 'cash'" class="space-y-4" aria-label="Cash">
        <form class="space-y-3 rounded-lg border border-default p-4" @submit.prevent="saveCash">
          <div class="grid gap-3 sm:grid-cols-3">
            <UFormField label="Balance on"><UInput v-model="cash.day" type="date" :max="data.today" class="w-full" /></UFormField>
            <UFormField v-for="(label, key) in CASH_ACCOUNTS" :key="key" :label="label"><UInput v-model="cash[key]" inputmode="decimal" autocomplete="off" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput></UFormField>
          </div>
          <p class="text-xs text-muted">Both on the same day, or money on its way from Paystack to the bank counts twice. Once a week is enough: they count for {{ data.missing.cashDays }} days.</p>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <UButton type="submit" label="Save the balance" :loading="busy" :disabled="!cash.day || !cash.bank.trim() || !cash.paystack.trim()" />
        </form>
        <RuleEntryCsv kind="cash" example="2027-03-05,bank,48250.00" @saved="refresh()" />
        <RuleEntryList :rows="data.cash" :what="what" :amount="cedis" none="No balance yet." @off="(r: EntryRow) => { off = r }" />
      </section>

      <section v-else class="space-y-4" aria-label="Ad spend">
        <form class="space-y-3 rounded-lg border border-default p-4" @submit.prevent="saveSpend">
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <UFormField label="Day"><UInput v-model="spend.day" type="date" :max="data.today" class="w-full" /></UFormField>
            <UFormField label="Channel" help="As its links have it (utm_source)"><UInput v-model="spend.line" list="rule-channels" autocapitalize="none" autocomplete="off" class="w-full" /></UFormField>
            <UFormField label="Campaign" help="As its links have it, or empty"><UInput v-model="spend.campaign" autocapitalize="none" autocomplete="off" class="w-full" /></UFormField>
            <UFormField label="Spent that day"><UInput v-model="spend.amount" inputmode="decimal" autocomplete="off" class="w-full" :ui="{ base: 'ps-13' }"><template #leading><span class="text-sm text-muted">GH₵</span></template></UInput></UFormField>
          </div>
          <datalist id="rule-channels"><option v-for="c in data.channels" :key="c" :value="c" /></datalist>
          <p class="text-xs text-muted">Every day a campaign runs needs an amount. When it stops, enter 0 for that day: the days after it count as 0 until you enter an amount again. A 0 with no campaign stops the whole channel.</p>
          <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
          <UButton type="submit" label="Save the day" :loading="busy" :disabled="!spend.day || !spend.line.trim() || !spend.amount.trim()" />
        </form>
        <RuleEntryCsv kind="spend" example="2027-03-05,instagram,easter,120.00" @saved="refresh()" />
        <RuleEntryList :rows="data.spend" :what="what" :amount="cedis" none="No ad spend yet. The rules take it that no ads run." @off="(r: EntryRow) => { off = r }" />
      </section>

      <UButton v-if="data.more && tab !== 'cost'" label="Show all" color="neutral" variant="outline" :loading="pending" @click="all = '1'" />

      <details v-if="data.ended.length" class="text-sm">
        <summary class="cursor-pointer text-muted">Corrected or taken off ({{ data.ended.length }} latest)</summary>
        <ul class="mt-2 divide-y divide-default rounded-lg border border-default">
          <li v-for="r in data.ended" :key="r.id" class="p-3"><span class="font-medium">{{ cedis(r.amountPesewas) }}</span> · {{ what(r) }} <span class="block text-xs text-muted">{{ r.by }} entered it {{ when(r.enteredAt) }}; {{ r.endedBy }} corrected it or took it off {{ when(r.endedAt!) }}</span></li>
        </ul>
      </details>
    </template>

    <UModal :open="!!off" title="Take this off?" description="It stops counting and is missing until someone enters it again. What it was stays on record." @update:open="(v: boolean) => { if (!v) off = null }">
      <template #body><p v-if="off" class="text-sm">{{ cedis(off.amountPesewas) }} · {{ what(off) }}</p></template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep it" color="neutral" variant="ghost" @click="off = null" />
          <UButton label="Take it off" color="error" :loading="busy" @click="takeOff" />
        </div>
      </template>
    </UModal>
  </div>
</template>
