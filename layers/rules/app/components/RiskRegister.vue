<script setup lang="ts">
/**
 * The risks and the dated papers on the control room (#1125, D447, D448): the
 * highest score first, each with its warning rules' colours beside it, then
 * what has to be renewed or filed and when. Opening one reviews or changes it.
 */
import type { RiskRegister } from '../../server/utils/riskRegister'
import { PAPER_KINDS, RISK_CATEGORIES } from '../../shared/utils/riskRegister'

const props = defineProps<{ register: RiskRegister, rules: Array<{ id: string, name: string }> }>()
const emit = defineEmits<{ saved: [], rule: [id: string] }>()
const dayWords = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const since = (n: number) => n <= 0 ? 'reviewed today' : `reviewed ${n} ${n === 1 ? 'day' : 'days'} ago`

/** An id opens one; 'new' adds one */
const risk = ref<string | null>(null)
const paper = ref<string | null>(null)
const openedRisk = computed(() => [...props.register.risks, ...props.register.closed.risks].find(r => r.id === risk.value) ?? null)
const openedPaper = computed(() => [...props.register.papers, ...props.register.closed.papers].find(p => p.id === paper.value) ?? null)
const closed = computed(() => props.register.closed.risks.length + props.register.closed.papers.length)
</script>

<template>
  <div class="grid gap-6 xl:grid-cols-[3fr_2fr]">
    <section class="space-y-3" aria-labelledby="risks">
      <div class="flex items-center justify-between gap-2">
        <h2 id="risks" class="scroll-mt-4 text-base font-semibold text-highlighted">Risks</h2>
        <UButton label="Add a risk" icon="i-lucide-plus" size="sm" color="neutral" variant="outline" @click="risk = 'new'" />
      </div>
      <p class="text-xs text-muted">The highest score first: how likely, times how bad, 1 to 5 each. One whose warning rule is crossed is <b>Crossed</b>, whatever its score.</p>
      <p v-if="!register.risks.length" class="text-sm text-muted">No risk is open.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="r in register.risks" :key="r.id" :data-risk="r.name" :data-state="r.state" class="space-y-1.5 p-3 text-sm">
          <button type="button" class="flex w-full items-start gap-3 text-left focus-visible:outline-2 focus-visible:outline-primary" @click="risk = r.id">
            <span class="w-9 shrink-0 text-center"><span class="block text-lg leading-tight font-semibold text-highlighted tabular-nums">{{ r.score }}</span><span class="block text-xs text-muted tabular-nums">{{ r.likelihood }} × {{ r.impact }}</span></span>
            <span class="min-w-0 flex-1">
              <span class="block font-medium text-highlighted">{{ r.name }}</span>
              <span class="block text-xs text-muted">{{ RISK_CATEGORIES[r.category] }} · {{ r.owner }} · <span :class="r.late ? 'font-medium text-warning' : ''">{{ since(r.reviewedDays) }}{{ r.late ? ', due a review' : '' }}</span></span>
            </span>
            <ControlRoomState :state="r.state" />
          </button>
          <p v-if="r.warnings.length" class="flex flex-wrap gap-x-3 gap-y-1 pl-12">
            <button v-for="w in r.warnings" :key="w.id" type="button" class="inline-flex items-center gap-1 text-left text-xs text-muted underline focus-visible:outline-2 focus-visible:outline-primary" @click="emit('rule', w.id)"><ControlRoomState bare :state="w.state" /><span><b>{{ w.id }}</b> {{ w.name }}</span></button>
          </p>
          <p v-else class="pl-12 text-xs text-muted">No rule warns of it: {{ r.signs ?? 'a person has to' }}</p>
        </li>
      </ul>
    </section>

    <section class="space-y-3" aria-labelledby="papers">
      <div class="flex items-center justify-between gap-2">
        <h2 id="papers" class="scroll-mt-4 text-base font-semibold text-highlighted">Dates to keep</h2>
        <UButton label="Add a date" icon="i-lucide-plus" size="sm" color="neutral" variant="outline" @click="paper = 'new'" />
      </div>
      <p class="text-xs text-muted">Licences, registrations, cover and filings, the soonest first. Each is <b>Crossed</b> from {{ register.lapseDays }} days before it lapses, or less for one that comes round often.</p>
      <p v-if="!register.papers.length" class="text-sm text-muted">Nothing is listed.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="p in register.papers" :key="p.id" :data-paper="p.name" :data-state="p.state">
          <button type="button" class="flex w-full items-start justify-between gap-3 p-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary" @click="paper = p.id">
            <span class="min-w-0">
              <span class="block font-medium text-highlighted">{{ p.name }}</span>
              <span class="block text-muted">{{ p.lapsesOn ? `${dayWords(p.lapsesOn)} · ${p.says}` : p.says }}</span>
              <span class="block text-xs text-muted">{{ PAPER_KINDS[p.kind] }} · {{ p.owner }}</span>
            </span>
            <ControlRoomState :state="p.state" />
          </button>
        </li>
      </ul>
      <details v-if="closed" class="text-sm">
        <summary class="cursor-pointer text-muted">Closed ({{ closed }})</summary>
        <ul class="mt-2 space-y-1">
          <li v-for="r in register.closed.risks" :key="r.id"><button type="button" class="text-primary underline" @click="risk = r.id">{{ r.name }}</button> <span class="text-muted">· risk</span></li>
          <li v-for="p in register.closed.papers" :key="p.id"><button type="button" class="text-primary underline" @click="paper = p.id">{{ p.name }}</button> <span class="text-muted">· {{ PAPER_KINDS[p.kind].toLowerCase() }}</span></li>
        </ul>
      </details>
    </section>

    <RiskSheet v-if="risk === 'new' || openedRisk" :key="`${risk} ${openedRisk?.updatedAt}`" :risk="openedRisk" :owners="register.owners" :rules="rules" @close="risk = null" @saved="emit('saved')" />
    <RiskPaperSheet v-if="paper === 'new' || openedPaper" :key="`${paper} ${openedPaper?.updatedAt}`" :paper="openedPaper" :owners="register.owners" @close="paper = null" @saved="emit('saved')" />
  </div>
</template>
