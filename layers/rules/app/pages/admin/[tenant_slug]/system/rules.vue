<script setup lang="ts">
/**
 * System → Rules (#1086, D430): every business limit as a numbered rule, with
 * its limits, levels, owner and whether the app enforces it yet. Opening one
 * shows its bounds and history and changes it (`RuleSheet`). On top, what the
 * playbooks ask or did (`RulePlaybooks`, #1089). Sys-admins only
 * (server middleware and the API both check).
 */
import type { ListedRule } from '../../../../../server/utils/rulebook'
import type { RuleArea, RulebookState } from '../../../../../shared/utils/rulebook'

interface Book { areas: Record<RuleArea, string>, states: Record<RulebookState, { label: string, says: string }>, levels: Record<string, { label: string, does: string }>, rules: ListedRule[] }
const { data, refresh, pending, error } = await useFetch<Book>('/api/admin/rulebook', { key: 'admin-rulebook' })

const COLOUR = { blocked: 'success', built: 'success', part: 'info', measured: 'primary', partly: 'info', pending: 'neutral', unbuilt: 'warning' } as const
const looking = ref('')
const state = ref<RulebookState | 'all'>('all')
const count = (s: RulebookState) => data.value?.rules.filter(r => r.state === s).length ?? 0
const states = computed(() => [
  { value: 'all' as const, label: `All (${data.value?.rules.length ?? 0})` },
  ...(Object.entries(data.value?.states ?? {}) as Array<[RulebookState, { label: string }]>).filter(([k]) => count(k)).map(([k, v]) => ({ value: k, label: `${v.label} (${count(k)})` }))
])
const found = computed(() => {
  const words = looking.value.trim().toLowerCase()
  return (data.value?.rules ?? []).filter(r => (state.value === 'all' || r.state === state.value)
    && (!words || r.id.toLowerCase() === words || `${r.name} ${r.measures} ${r.response} ${r.owner}`.toLowerCase().includes(words)))
})
const areas = computed(() => (Object.entries(data.value?.areas ?? {}) as Array<[RuleArea, string]>)
  .map(([key, label]) => ({ key, label, rules: found.value.filter(r => r.area === key) })).filter(a => a.rules.length))

/** `?rule=R5` opens on it: the control room's way to a rule's limits (#1088) */
const asked = useRoute().query.rule
const open = ref<string | null>(typeof asked === 'string' && data.value?.rules.some(r => r.id === asked) ? asked : null)
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="flex items-start justify-between gap-4">
      <div class="space-y-1">
        <h1 class="text-xl font-semibold text-highlighted">Rules</h1>
        <p class="max-w-3xl text-sm text-muted">
          The limits the business runs on, each kept here once, with a number to call it by. The label says whether the app acts on it yet. Open a rule to change it: that needs two-step sign-in and a reason, and applies from then on.
        </p>
      </div>
      <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="pending" aria-label="Refresh" @click="refresh()" />
    </div>

    <UAlert v-if="error" color="error" variant="subtle" title="The rules didn't load" :description="error.statusMessage || 'Try again in a moment.'" />
    <template v-else-if="data">
      <RulePlaybooks />
      <div class="flex flex-wrap items-center gap-2">
        <UInput v-model="looking" icon="i-lucide-search" placeholder="R5, refunds, partner…" aria-label="Find a rule" class="w-full sm:w-64" />
        <USelect v-model="state" :items="states" aria-label="Where it stands" class="w-full sm:w-60" />
        <UButton label="How the rules work" icon="i-lucide-settings-2" color="neutral" variant="ghost" @click="open = 'rulebook'" />
      </div>

      <details class="text-sm">
        <summary class="cursor-pointer text-muted">What the levels and labels mean</summary>
        <dl class="mt-2 grid max-w-4xl gap-x-6 gap-y-1 sm:grid-cols-2">
          <div v-for="(l, k) in data.levels" :key="k"><dt class="inline font-medium">{{ k }} · {{ l.label }}:</dt> <dd class="inline text-muted">{{ l.does }}</dd></div>
          <div><dt class="inline font-medium">Block:</dt> <dd class="inline text-muted">It stops the act itself. It has no level to choose.</dd></div>
          <div v-for="(s, k) in data.states" :key="k"><dt class="inline font-medium">{{ s.label }}:</dt> <dd class="inline text-muted">{{ s.says }}</dd></div>
        </dl>
      </details>

      <p v-if="!areas.length" class="text-sm text-muted">No rule matches. <UButton label="Show them all" variant="link" class="px-1" @click="looking = ''; state = 'all'" /></p>
      <section v-for="a in areas" :key="a.key" class="space-y-2" :aria-labelledby="`area-${a.key}`">
        <h2 :id="`area-${a.key}`" class="text-base font-semibold text-highlighted">{{ a.label }}</h2>
        <ul class="divide-y divide-default rounded-lg border border-default">
          <li v-for="r in a.rules" :key="r.id" :data-rule="r.id">
            <button type="button" class="grid w-full gap-x-4 gap-y-1 p-3 text-left hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary sm:grid-cols-[3rem_1fr_auto]" @click="open = r.id">
              <span class="font-mono text-sm font-semibold text-highlighted">{{ r.id }}</span>
              <span class="min-w-0 space-y-1">
                <span class="block font-medium text-highlighted">{{ r.name }}</span>
                <span v-if="r.limits.length || r.kept.length" class="block text-sm">
                  <template v-for="(l, i) in [...r.limits, ...r.kept]" :key="i"><span v-if="i" class="text-muted"> · </span><span class="text-muted">{{ l.label }}: </span><span class="font-medium" :class="l.value === 'Not set' ? 'text-warning' : ''">{{ l.value }}</span></template>
                </span>
                <span v-else class="block text-sm text-muted">{{ r.measures }}</span>
                <span v-for="l in r.levels" :key="l.key" class="block text-xs text-muted">{{ l.when }}: level {{ l.now }}{{ l.now === l.target ? '' : `, meant for ${l.target}` }}</span>
                <span class="block text-xs text-muted">{{ r.checked }} · {{ r.owner }}</span>
              </span>
              <span class="flex flex-wrap items-start gap-1 sm:justify-end">
                <UBadge :label="data.states[r.state].label" :color="COLOUR[r.state]" variant="subtle" />
                <UBadge v-if="r.block" label="Block" color="neutral" variant="outline" />
              </span>
            </button>
          </li>
        </ul>
      </section>
    </template>

    <RuleSheet v-if="open" :id="open" :key="open" @close="open = null" @saved="refresh()" />
  </div>
</template>
