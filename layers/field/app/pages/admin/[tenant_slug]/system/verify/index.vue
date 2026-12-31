<script setup lang="ts">
/**
 * System → Packs to check (#1106, D456): every pack a scout sent, the longest
 * wait first, from our call to the test in person to the draft product.
 * Sys-admins only. docs/manual/78-packs-to-check.md
 */
import { categoryName } from '../../../../../../shared/utils/scouts'
import { VERIFY_STAGES, waitWords } from '../../../../../../shared/utils/verify'
import type { VerifyOffice } from '../../../../../../server/utils/verify'

const route = useRoute()
const base = computed(() => `/admin/${route.params.tenant_slug}/system/verify`)
const { data, error } = await useFetch<VerifyOffice>('/api/admin/verify', { key: 'admin-verify' })
type Line = VerifyOffice['waiting'][number]
const day = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', timeZone: 'UTC' })
const groups = computed(() => ([['call', 'Ring them'], ['test', 'Go and try it'], ['passed', 'Make the product']] as const).map(([stage, title]) => ({ stage, title, rows: (data.value?.waiting ?? []).filter(l => l.stage === stage) })))
const about = (hours: number) => hours < 1 ? 'an hour' : waitWords(hours)
const next = (l: Line) => l.saidNo
  ? 'They told the scout no since'
  : l.stage === 'call'
    ? l.tries ? `Rung ${l.tries === 1 ? 'once' : `${l.tries} times`}, no answer yet` : 'Not rung yet'
    : l.stage === 'test' ? l.testDay ? `${l.tester ?? 'Someone who left'} goes on ${day(l.testDay)}` : 'No day booked yet' : 'Passed, not in Catalogue yet'
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Packs to check</h1>
      <p class="max-w-3xl text-sm text-muted">What scouts sent us. Ring the business to check what is written, then go and try it like a guest. Whoever brought a partner does neither.</p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data">
      <p v-if="data.middle.call != null || data.middle.test != null" class="text-sm text-muted">
        In the last {{ data.middle.days }} days, half waited no longer than
        <template v-if="data.middle.call != null"><b class="text-highlighted">{{ about(data.middle.call) }}</b> for the call</template><template v-if="data.middle.call != null && data.middle.test != null"> and </template><template v-if="data.middle.test != null"><b class="text-highlighted">{{ about(data.middle.test) }}</b> for the test after it</template>.
      </p>

      <UCard v-if="!data.waiting.length"><p class="text-sm text-muted">Nothing waits. A pack comes here as soon as a scout sends it.</p></UCard>
      <template v-for="g in groups" :key="g.stage">
        <UCard v-if="g.rows.length">
          <template #header><h2 class="font-semibold text-highlighted">{{ g.title }} ({{ g.rows.length }})</h2></template>
          <ul class="divide-y divide-default">
            <li v-for="l in g.rows" :key="l.id" class="first:-mt-2 last:-mb-2">
              <NuxtLink :to="`${base}/${l.id}`" class="-mx-2 grid gap-x-4 gap-y-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary sm:grid-cols-[minmax(0,1fr)_14rem_9rem] sm:items-center">
                <span class="min-w-0"><span class="block break-words font-medium text-highlighted">{{ l.name }}</span><span class="block text-sm text-muted">{{ categoryName(l.category, data.categories) }}, {{ l.area }} · from {{ l.scout ?? 'someone who left' }}</span></span>
                <span class="text-sm" :class="l.saidNo ? 'text-error' : 'text-muted'">{{ next(l) }}</span>
                <span class="flex flex-wrap items-center gap-2 text-sm sm:justify-end"><UBadge v-if="l.late" label="Late" color="warning" variant="subtle" /><span class="tabular-nums text-highlighted"><span class="sr-only">Has waited </span>{{ waitWords(l.waiting ?? 0) }}</span></span>
              </NuxtLink>
            </li>
          </ul>
        </UCard>
      </template>

      <UCard v-if="data.done.length">
        <template #header><h2 class="font-semibold text-highlighted">Finished lately</h2></template>
        <ul class="divide-y divide-default">
          <li v-for="l in data.done" :key="l.id" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
            <NuxtLink :to="`${base}/${l.id}`" class="min-w-0 break-words font-medium text-highlighted hover:underline">{{ l.name }}</NuxtLink>
            <span class="text-sm text-muted">{{ l.stage === 'passed' ? 'In Catalogue' : VERIFY_STAGES[l.stage] }}, {{ day(l.endedAt!) }}</span>
          </li>
        </ul>
      </UCard>

      <AdminRuleSettings group="pack-checks" />
    </template>
  </div>
</template>
