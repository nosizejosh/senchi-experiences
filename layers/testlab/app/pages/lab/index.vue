<script setup lang="ts">
/**
 * /lab: the tester's home (Test Lab, D64). Two-step sign-in comes first;
 * then their rounds (#280), what they've earned (#280) and their devices and
 * MoMo details (#279). The server refuses this page to non-testers (404).
 */
import { cedis } from '../../../../booking/shared/utils/receipt'

interface Device { kind: string, model: string, os?: string, browsers?: string[] }
interface Me {
  name: string
  status: 'active' | 'paused' | 'ended'
  twoFactor: boolean
  devices: Device[]
  agreementSignedOn: string | null
  momoName?: string | null
  momoNumber?: string | null
  momoNetwork?: string | null
}
interface CaseRow { id: string, number: string, title: string, minutes: number, stepsHtml: string, expectedHtml: string, report: { id: string, result: string, status: string, reason: string | null, issueNumber: number | null } | null }
interface Round {
  id: string, name: string, kind: string, source: string | null, dueOn: string
  assignments: Array<{ id: string, plan: { name: string, docUrl: string | null }, section: string, inFiles: boolean, sectionName: string | null, sectionHtml: string, setupHtml: string, cell: string, cellLabel: string, cases: CaseRow[] }>
}
interface Statement {
  month: string
  reports: Array<{ id: string, number: string, title: string, result: string, status: string, reason: string | null, minutes: number, verifiedMinutes: number | null, newIssue: boolean, issueNumber: number | null, reviewedAt: string }>
  pay: { verifiedMinutes: number, newIssues: number, basePesewas: number, bonusPesewas: number, totalPesewas: number } | null
}

useHead({ title: 'Test Lab' })
const { data: me, error, refresh } = await useFetch<Me>('/api/lab/me')
if (error.value?.statusCode === 404) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const ready = computed(() => !!me.value && me.value.status === 'active' && me.value.twoFactor)

const tab = ref('rounds')
const tabs = [{ label: 'Rounds', value: 'rounds', icon: 'i-lucide-list-checks' }, { label: 'My pay', value: 'pay', icon: 'i-lucide-wallet' }, { label: 'My details', value: 'details', icon: 'i-lucide-smartphone' }]

const { data: rounds, refresh: refreshRounds } = await useFetch<Round[]>('/api/lab/rounds', { default: () => [], immediate: ready.value })
watch(ready, (r) => { if (r) refreshRounds() })

const thisMonth = new Date().toISOString().slice(0, 7)
const month = ref(thisMonth)
const { data: statement } = await useFetch<Statement>('/api/lab/pay', { query: { month }, immediate: !!me.value?.twoFactor, watch: [month] })
const prevMonth = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7) }
const nextMonth = (m: string) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7) }
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

const STATUS: Record<string, { label: string, color: 'neutral' | 'success' | 'error' | 'warning' }> = {
  pending: { label: 'Waiting for review', color: 'warning' },
  accepted: { label: 'Accepted', color: 'success' },
  rejected: { label: 'Rejected: redo it', color: 'error' }
}
const done = (a: Round['assignments'][number]) => a.cases.filter(c => c.report && c.report.status !== 'rejected').length
const dueLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
</script>

<template>
  <div class="mx-auto max-w-xl p-4 sm:p-6 space-y-5">
    <div class="flex items-start justify-between gap-2">
      <div>
        <h1 class="text-xl font-semibold text-highlighted">Test Lab</h1>
        <p v-if="me" class="text-sm text-muted">Hello {{ me.name }}.</p>
      </div>
      <div class="flex items-center gap-1">
        <!-- What changed and what to test again (#333) -->
        <UButton to="/lab/whats-new" icon="i-lucide-sparkles" color="neutral" variant="ghost" label="What's new" />
        <!-- How rounds, reports and pay work (#332): a plain link, not the shared button, so /lab loads nothing more -->
        <UButton to="/lab/help?for=/lab" icon="i-lucide-circle-help" color="neutral" variant="ghost" aria-label="Help for this page" title="Help for this page" />
      </div>
    </div>

    <UAlert
      v-if="me && me.status !== 'active'" color="neutral" variant="outline" icon="i-lucide-pause"
      title="Your Test Lab access is paused" description="You can't take rounds or report tests just now. Ask 82Brands if you think this is a mistake."
    />

    <template v-else-if="me && !me.twoFactor">
      <UAlert
        color="primary" variant="soft" icon="i-lucide-shield-check" title="First, turn on two-step sign-in"
        description="Testers sign in with a password and a code from an authenticator app (Google Authenticator, Microsoft Authenticator or similar). Set it up below, keep the backup codes somewhere safe, then press Continue."
      />
      <SettingsTwoFactorCard />
      <UButton label="Continue" icon="i-lucide-arrow-right" @click="refresh()" />
    </template>

    <template v-else-if="me">
      <UTabs v-model="tab" :items="tabs" :content="false" class="w-full" />

      <div v-if="tab === 'rounds'" class="space-y-4">
        <UCard v-if="!rounds.length">
          <h2 class="font-semibold mb-1">No rounds for you yet</h2>
          <p class="text-sm text-muted">When a round starts, your sections and tests appear here. Make sure your phones and browsers are listed under My details: rounds are given to the testers who have the right ones.</p>
          <p v-if="!me.agreementSignedOn" class="text-sm text-muted mt-2">Rounds start once 82Brands has your signed agreement.</p>
        </UCard>
        <UCard v-for="r in rounds" :key="r.id">
          <template #header>
            <h2 class="font-semibold">{{ r.name }}</h2>
            <p class="text-sm text-muted">Due {{ dueLabel(r.dueOn) }}<span v-if="r.source"> · {{ r.source }}</span></p>
          </template>
          <div class="space-y-5">
            <section v-for="a in r.assignments" :key="a.id">
              <div class="flex flex-wrap items-baseline justify-between gap-2">
                <h3 class="font-medium">Section {{ a.section }} · {{ a.cellLabel }}</h3>
                <span class="text-sm text-muted">{{ done(a) }} of {{ a.cases.length }} done</span>
              </div>
              <p class="text-sm text-muted mb-2">
                <template v-if="a.inFiles">{{ a.plan.name }}<span v-if="a.sectionName">, section {{ a.section }}: {{ a.sectionName }}</span>. Tap a test for its steps and the exact result to expect.</template>
                <!-- A plan not moved into docs/test-plans yet keeps its doc (D157) -->
                <template v-else>
                  <a v-if="a.plan.docUrl" :href="a.plan.docUrl" target="_blank" rel="noopener" class="underline">{{ a.plan.name }}</a><span v-else>{{ a.plan.name }}</span>: read each test's steps and expected result there.
                </template>
              </p>
              <!-- From the master test plan in the deployed files (#484, D156) -->
              <details v-if="a.setupHtml" class="mb-2 rounded-md border border-default p-3 text-sm">
                <summary class="cursor-pointer font-medium">Test data to set up first (section 0)</summary>
                <TestlabPlanText :html="a.setupHtml" class="mt-2" />
              </details>
              <details v-if="a.sectionHtml" class="mb-2 rounded-md border border-default p-3 text-sm">
                <summary class="cursor-pointer font-medium">About section {{ a.section }}</summary>
                <TestlabPlanText :html="a.sectionHtml" class="mt-2" />
              </details>
              <ul class="divide-y divide-default rounded-md border border-default">
                <li v-for="c in a.cases" :key="c.id">
                  <NuxtLink :to="`/lab/report/${a.id}/${c.id}`" class="flex items-center justify-between gap-3 p-3 hover:bg-elevated">
                    <span><span class="font-mono font-medium">{{ c.number }}</span> {{ c.title }}<span class="block text-xs text-muted">about {{ c.minutes }} min</span></span>
                    <UBadge v-if="c.report" :label="STATUS[c.report.status]?.label ?? c.report.status" :color="STATUS[c.report.status]?.color ?? 'neutral'" variant="subtle" class="shrink-0" />
                    <UIcon v-else name="i-lucide-chevron-right" class="shrink-0 text-muted" />
                  </NuxtLink>
                </li>
              </ul>
            </section>
          </div>
        </UCard>
      </div>

      <div v-else-if="tab === 'pay'" class="space-y-4">
        <div class="flex items-center justify-between">
          <UButton variant="ghost" icon="i-lucide-chevron-left" aria-label="Previous month" @click="month = prevMonth(month)" />
          <h2 class="font-semibold">{{ monthLabel(month) }}</h2>
          <UButton variant="ghost" icon="i-lucide-chevron-right" aria-label="Next month" :disabled="month >= thisMonth" @click="month = nextMonth(month)" />
        </div>
        <UCard>
          <dl class="grid grid-cols-2 gap-2 text-sm">
            <dt class="text-muted">Verified time</dt><dd class="text-right">{{ Math.floor((statement?.pay?.verifiedMinutes ?? 0) / 60) }} h {{ (statement?.pay?.verifiedMinutes ?? 0) % 60 }} min</dd>
            <dt class="text-muted">For time</dt><dd class="text-right">{{ cedis(statement?.pay?.basePesewas ?? 0) }}</dd>
            <dt class="text-muted">Bonus ({{ statement?.pay?.newIssues ?? 0 }} new issues)</dt><dd class="text-right">{{ cedis(statement?.pay?.bonusPesewas ?? 0) }}</dd>
            <dt class="font-semibold">Total</dt><dd class="text-right font-semibold">{{ cedis(statement?.pay?.totalPesewas ?? 0) }}</dd>
          </dl>
          <p class="mt-3 text-xs text-muted">Counts reports reviewed this month. Paid by mobile money after the month ends, before tax withheld if any. Estimates until your agreement says otherwise.</p>
        </UCard>
        <UCard v-if="statement?.reports.length">
          <template #header><h3 class="font-semibold">Reviewed this month</h3></template>
          <ul class="divide-y divide-default text-sm">
            <li v-for="r in statement.reports" :key="r.id" class="py-2">
              <div class="flex justify-between gap-2">
                <span><span class="font-mono">{{ r.number }}</span> {{ r.title }}</span>
                <UBadge :label="STATUS[r.status]?.label ?? r.status" :color="STATUS[r.status]?.color ?? 'neutral'" variant="subtle" class="shrink-0" />
              </div>
              <p class="text-muted">
                {{ r.minutes }} min logged<span v-if="r.status === 'accepted'">, {{ r.verifiedMinutes }} verified</span><span v-if="r.newIssue">, opened issue #{{ r.issueNumber }}</span>
              </p>
              <p v-if="r.reason" class="text-muted">“{{ r.reason }}”</p>
            </li>
          </ul>
        </UCard>
      </div>

      <TestlabMyDetails v-else :me="me" @saved="refresh()" />
    </template>
  </div>
</template>
