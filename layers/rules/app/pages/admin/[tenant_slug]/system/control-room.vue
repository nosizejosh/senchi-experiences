<script setup lang="ts">
/**
 * System → Control room (#1088, D446): whether the business is inside its
 * limits, on a phone. The gates, the stop rules, this month's sales against
 * break-even, each AI desk against its cap, the risks and the dates to keep
 * (#1125), then every rule by colour. A
 * figure opens the bookings or entries behind it. Sys-admins only (server
 * middleware and the API both check). docs/manual/72-control-room.md
 */
import type { ControlRoom } from '../../../../../server/utils/controlRoom'
import { CONTROL_ORDER, type ControlState } from '../../../../../shared/utils/controlRoom'

const { data, refresh, pending, error } = await useFetch<ControlRoom>('/api/admin/control-room', { key: 'admin-control-room' })
const route = useRoute()
const system = computed(() => `/admin/${route.params.tenant_slug}/system`)
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthWords = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })
const cedis = (p: number) => `GH₵${Math.round(p / 100).toLocaleString('en-GB')}`

const show = ref<ControlState | 'all'>('all')
const count = (s: ControlState) => data.value?.rules.filter(r => r.state === s).length ?? 0
const tiles = computed(() => (data.value?.rules ?? []).filter(r => show.value === 'all' || r.state === show.value).toSorted((a, b) => CONTROL_ORDER.indexOf(a.state) - CONTROL_ORDER.indexOf(b.state)))
/** Those with no number are a list of their own under the tiles: each is a line, not a card with nothing on it */
const numbered = computed(() => tiles.value.filter(r => r.state !== 'none'))
const unknown = computed(() => tiles.value.filter(r => r.state === 'none'))
const rule = ref<string | null>(null)
const opened = computed(() => data.value?.rules.find(r => r.id === rule.value) ?? null)

/** A figure at the top, opened on what is behind it */
const figure = ref<{ title: string, measure: string, part: string, day: string | null } | null>(null)
const behindGate = (part: string | null, title: string) => { if (part) figure.value = { title, measure: 'gates', part, day: data.value?.gatesDay ?? null } }
const stopDay = computed(() => data.value?.rules.find(r => r.id === 'R31')?.day ?? null)

/** #risks and #papers: the page scrolls inside its panel, which the browser's own jump doesn't reach. The address is cleared after, so the same way works twice */
const router = useRouter()
async function toPlace() {
  const id = route.hash.slice(1)
  if (id !== 'risks' && id !== 'papers') return
  rule.value = null
  figure.value = null
  await nextTick()
  // Once a closing sheet has let the page scroll again
  setTimeout(() => {
    document.getElementById(id)?.scrollIntoView({ block: 'start' })
    void router.replace({ query: route.query, hash: '' })
  }, 350)
}
onMounted(toPlace)
watch(() => route.hash, toPlace)
const undated = computed(() => data.value?.register.papers.filter(p => !p.lapsesOn).length ?? 0)

const sold = computed(() => {
  const s = data.value?.sales
  if (!s?.breakEvenPesewas) return null
  return Math.min(100, Math.max(0, Math.round(s.salesPesewas * 100 / s.breakEvenPesewas)))
})
const share = (d: { spentPesewas: number | null, capPesewas: number | null }) => d.capPesewas ? Math.min(100, Math.round((d.spentPesewas ?? 0) * 100 / d.capPesewas)) : 0
const barColor = (s: ControlState) => s === 'red' ? 'error' : s === 'amber' ? 'warning' : 'neutral'
</script>

<template>
  <div class="space-y-8 p-4" data-control-room>
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Control room</h1>
        <p class="max-w-3xl text-sm text-muted">Whether the business is inside its limits, and what to do when it isn't. Tap a number for the bookings or entries behind it.</p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The control room didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <UAlert v-if="data.missing" color="warning" variant="subtle" icon="i-lucide-pencil-line" title="Some rules wait for figures from you" :description="`${data.missing} ${data.missing === 1 ? 'thing is' : 'things are'} missing from Costs and cash.`" :actions="[{ label: 'Enter them', to: `${system}/costs`, color: 'neutral', variant: 'outline' }]" />

      <UAlert v-if="undated" color="warning" variant="subtle" icon="i-lucide-calendar-x" :title="undated === 1 ? 'One of the dates to keep is missing' : `${undated} of the dates to keep are missing`" description="Nobody can say whether these have lapsed. Give each the day on its paper." :actions="[{ label: 'Give them', to: '#papers', color: 'neutral', variant: 'outline' }]" />

      <section class="space-y-3" aria-labelledby="gates">
        <h2 id="gates" class="text-base font-semibold text-highlighted">Gates</h2>
        <div class="grid gap-3 lg:grid-cols-3">
          <UCard v-for="g in data.gates" :key="g.id" :data-gate="g.id" :ui="{ body: 'p-4 sm:p-4 space-y-3' }">
            <div class="flex items-baseline justify-between gap-2">
              <h3 class="font-medium text-highlighted">{{ g.name }}</h3>
              <span class="text-sm text-muted">{{ g.met ? 'All met' : `${g.needs.filter(n => n.done).length} of ${g.needs.length} met` }}</span>
            </div>
            <UProgress :model-value="Math.round(g.far * 100)" :color="g.met ? 'success' : 'neutral'" :aria-label="`${g.name}: ${Math.round(g.far * 100)}% of the way`" />
            <ul class="space-y-2 text-sm">
              <li v-for="n in g.needs" :key="n.label" class="flex items-start justify-between gap-3">
                <span class="flex min-w-0 items-start gap-2"><ControlRoomState bare :state="n.done ? 'green' : n.why ? 'none' : 'watch'" class="mt-0.5" /><span class="min-w-0">{{ n.label }}<span v-if="n.why" class="block text-xs text-muted">{{ n.why }}</span></span></span>
                <button v-if="n.part && n.have !== 'Not known'" type="button" class="shrink-0 text-right text-primary underline tabular-nums focus-visible:outline-2 focus-visible:outline-primary" :aria-label="`${n.label}: ${n.have} of ${n.need}. See what is behind it`" @click="behindGate(n.part, `${g.name}: ${n.label.toLowerCase()}`)">{{ n.have }} of {{ n.need }}</button>
                <span v-else class="shrink-0 text-right text-muted">Needs {{ n.need }}</span>
              </li>
            </ul>
          </UCard>
        </div>
        <p class="text-xs text-muted">A gate never opens by itself: that is your decision.</p>
      </section>

      <section class="space-y-3" aria-labelledby="stops">
        <h2 id="stops" class="text-base font-semibold text-highlighted">Stop rules</h2>
        <ul class="divide-y divide-default rounded-lg border border-default">
          <li v-for="s in data.stops" :key="s.key" class="flex items-start justify-between gap-3 p-3" :data-stop="s.key">
            <div class="min-w-0 text-sm">
              <p class="font-medium text-highlighted">{{ s.label }}<template v-if="s.date">: {{ dayWords(s.date) }}</template></p>
              <p v-if="s.daysLeft != null" class="text-muted">{{ s.daysLeft > 0 ? `${s.daysLeft} ${s.daysLeft === 1 ? 'day' : 'days'} left` : s.daysLeft === 0 ? 'Today' : 'Passed' }}</p>
              <button v-if="s.at != null || s.state === 'red'" type="button" class="text-left text-primary underline focus-visible:outline-2 focus-visible:outline-primary" :aria-label="`${s.value}. See what is behind it`" @click="figure = { title: s.label, measure: 'stop_rules', part: s.part, day: s.day ?? stopDay }">{{ s.value }}</button>
              <p v-else>{{ s.value }}</p>
              <p v-if="!s.date" class="text-xs text-muted">{{ s.limit }}</p>
              <p v-if="s.why && s.why !== s.value" class="text-xs text-muted">{{ s.why }}</p>
            </div>
            <ControlRoomState :state="s.state" />
          </li>
        </ul>
      </section>

      <div class="grid gap-6 lg:grid-cols-2">
        <section class="space-y-3" aria-labelledby="sales" data-sales>
          <h2 id="sales" class="text-base font-semibold text-highlighted">Sales in {{ monthWords(data.sales.month) }}</h2>
          <UCard :ui="{ body: 'p-4 sm:p-4 space-y-2' }">
            <button type="button" class="text-3xl font-semibold text-highlighted underline decoration-1 underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary" :aria-label="`${cedis(data.sales.salesPesewas)} so far. See the bookings`" @click="figure = { title: `Sales in ${monthWords(data!.sales.month)}`, measure: 'sales', part: '', day: data!.sales.to }">{{ cedis(data.sales.salesPesewas) }}</button>
            <template v-if="data.sales.breakEvenPesewas">
              <UProgress :model-value="sold" :color="data.sales.salesPesewas >= data.sales.breakEvenPesewas ? 'success' : 'neutral'" :aria-label="`${sold}% of break-even`" />
              <p class="text-sm text-muted">so far, of <button type="button" class="text-primary underline focus-visible:outline-2 focus-visible:outline-primary" aria-label="Break-even: see what is behind it" @click="behindGate('break_even_sales', 'Break-even')">{{ cedis(data.sales.breakEvenPesewas) }}</button> a month to break even. What guests paid, less refunds.</p>
            </template>
            <p v-else class="text-sm text-muted">so far. Break-even isn't known yet: {{ data.sales.why }}.</p>
          </UCard>
        </section>

        <section class="space-y-3" aria-labelledby="desks">
          <h2 id="desks" class="text-base font-semibold text-highlighted">AI desks this month</h2>
          <p v-if="!data.desks.length" class="text-sm text-muted">Not worked out yet.</p>
          <ul v-else class="divide-y divide-default rounded-lg border border-default">
            <li v-for="d in data.desks" :key="d.part" class="space-y-1.5 p-3 text-sm" :data-desk="d.part">
              <div class="flex items-center justify-between gap-3">
                <span class="flex min-w-0 items-center gap-2"><ControlRoomState bare :state="d.state" /><NuxtLink :to="`${system}/${d.part.startsWith('desk:') ? 'ai-desks' : 'concierge'}`" class="truncate text-primary underline">{{ d.name }}</NuxtLink></span>
                <span class="shrink-0 text-muted tabular-nums">{{ d.spentPesewas == null ? 'Out of date' : `${cedis(d.spentPesewas)} of ${d.capPesewas == null ? 'no cap' : cedis(d.capPesewas)}` }}</span>
              </div>
              <UProgress v-if="d.capPesewas && d.spentPesewas != null" size="sm" :model-value="share(d)" :color="barColor(d.state)" :aria-label="`${d.name}: ${share(d)}% of its cap`" />
            </li>
          </ul>
        </section>
      </div>

      <RiskRegister :register="data.register" :rules="data.rules" @saved="refresh()" @rule="(id: string) => { rule = id }" />

      <section class="space-y-3" aria-labelledby="rules">
        <h2 id="rules" class="text-base font-semibold text-highlighted">Every rule</h2>
        <div class="flex flex-wrap gap-2" role="group" aria-label="Show">
          <UButton :label="`All (${data.rules.length})`" size="sm" :color="show === 'all' ? 'primary' : 'neutral'" :variant="show === 'all' ? 'solid' : 'outline'" :aria-pressed="show === 'all'" @click="show = 'all'" />
          <UButton v-for="s in CONTROL_ORDER.filter(count)" :key="s" :label="`${data.states[s].label} (${count(s)})`" size="sm" :color="show === s ? 'primary' : 'neutral'" :variant="show === s ? 'solid' : 'outline'" :aria-pressed="show === s" @click="show = s" />
        </div>
        <details class="text-sm">
          <summary class="cursor-pointer text-muted">What the colours mean</summary>
          <dl class="mt-2 space-y-1"><div v-for="s in CONTROL_ORDER" :key="s"><dt class="inline font-medium">{{ data.states[s].label }}:</dt> <dd class="inline text-muted">{{ data.states[s].says }}</dd></div></dl>
        </details>
        <ul v-if="numbered.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <li v-for="r in numbered" :key="r.id" :data-rule="r.id" :data-state="r.state" class="flex flex-col gap-3 rounded-lg border border-default p-3">
            <button type="button" class="space-y-2 text-left focus-visible:outline-2 focus-visible:outline-primary" @click="rule = r.id">
              <span class="flex items-start justify-between gap-2">
                <span class="min-w-0 text-sm text-muted"><span class="font-mono font-semibold text-highlighted">{{ r.id }}</span> {{ r.name }}</span>
                <ControlRoomState :state="r.state" />
              </span>
              <template v-if="r.lines[0]">
                <span class="block break-words" :class="r.lines[0].at == null ? 'text-sm' : 'text-lg font-semibold text-highlighted'">{{ r.lines[0].value }}</span>
                <span class="block text-xs text-muted">{{ r.lines[0].label }}<template v-if="r.lines[0].limit"> · {{ r.lines[0].limit }}</template></span>
                <span v-if="r.lines[0].why && r.lines[0].why !== r.lines[0].value" class="block text-xs text-muted">{{ r.lines[0].why }}</span>
              </template>
              <span v-if="r.partly" class="block text-xs text-muted">A part of it isn't measured yet</span>
              <span v-if="r.trend && r.trendOf" class="block text-xs text-muted">{{ r.trendOf }}, over {{ data.trendDays }} days</span>
              <ControlRoomTrend v-if="r.trend" :rule="r.id" :days="r.trend.days" :unit="r.trend.unit" :limit-at="r.trend.limitAt" :limit="r.trend.limit" :today="data.today" :back="data.trendDays" />
            </button>
            <div v-if="r.state === 'red' || r.tasks.length" class="mt-auto space-y-2 border-t border-default pt-2 text-sm">
              <p v-if="r.state === 'red'" data-response>{{ r.response }}</p>
              <UButton v-for="t in r.tasks" :key="t.label" :to="`${system}/${t.to}`" :label="t.label" size="sm" color="neutral" variant="outline" trailing-icon="i-lucide-arrow-right" />
            </div>
          </li>
        </ul>
        <template v-if="unknown.length">
          <h3 class="pt-2 text-sm font-medium text-highlighted">No number yet</h3>
          <ul class="divide-y divide-default rounded-lg border border-default">
            <li v-for="r in unknown" :key="r.id" :data-rule="r.id" :data-state="r.state">
              <button type="button" class="flex w-full items-start gap-2 p-3 text-left text-sm hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary" @click="rule = r.id">
                <ControlRoomState bare :state="r.state" class="mt-0.5" />
                <span class="min-w-0"><span class="font-mono font-semibold text-highlighted">{{ r.id }}</span> {{ r.name }}<span class="block text-xs text-muted">{{ r.lines[0]?.why ?? r.lines[0]?.value }}</span></span>
              </button>
            </li>
          </ul>
        </template>
      </section>

      <AdminRuleSettings group="control-room" @saved="refresh()" />
    </template>

    <ControlRoomRule v-if="opened && data" :key="opened.id" :rule="opened" :today="data.today" :back="data.trendDays" @close="rule = null" />
    <USlideover v-if="figure" :open="true" :title="figure.title" description="The bookings or entries this figure was worked out from." :ui="{ content: 'max-w-xl' }" @update:open="(v: boolean) => { if (!v) figure = null }">
      <template #body>
        <ControlRoomBehind :measure="figure.measure" :part="figure.part" :day="figure.day" />
      </template>
    </USlideover>
  </div>
</template>
