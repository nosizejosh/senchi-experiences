<script setup lang="ts">
/** System → Activity: whether the log is as it was written (#1035, D425), and the button that checks every day of it now */
import { fetchProblem } from '../../../booking/shared/utils/staff'

interface State { from: string | null, to: string | null, events: number, cleared: number, checkedAt: string | null, allCheckedSince: string | null, problems: Array<{ day: string, keptAs: 'money' | 'access' | 'rest', events: number, found: number, since: string }> }
const { data, error, refresh } = await useFetch<State>('/api/admin/activity/log')
const toast = useToast()
const checking = ref(false)
const KEPT_AS = { money: 'Money', access: 'Who looked', rest: 'Everything else' }
const day = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Accra' })
const time = (d: string) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })
const many = (n: number) => `${n.toLocaleString('en-GB')} ${n === 1 ? 'event' : 'events'}`

async function check() {
  checking.value = true
  try {
    const r = await $fetch<State & { checked: number }>('/api/admin/activity/check', { method: 'POST' })
    data.value = r
    if (!r.problems.length) toast.add({ title: 'Every day is as it was written', color: 'success' })
  }
  catch (e) { toast.add({ title: fetchProblem(e).message, color: 'error' }) }
  finally { checking.value = false }
}
</script>

<template>
  <section class="rounded-lg border border-default p-4" aria-labelledby="log-state">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 max-w-3xl">
        <h2 id="log-state" class="font-semibold text-highlighted">Is it as it was written?</h2>
        <p class="mt-1 text-sm text-muted">Nothing here can be changed, and each night the day before is counted and sealed. If anyone gets round that in the database, the seal no longer fits and you are told.</p>
      </div>
      <UButton label="Check every day now" icon="i-lucide-shield-check" color="neutral" variant="outline" class="min-h-11 sm:min-h-0" :loading="checking" @click="check" />
    </div>
    <UAlert v-if="error" class="mt-3" color="error" variant="subtle" :title="fetchProblem(error).message" :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: () => { refresh() } }]" />
    <template v-else-if="data">
      <UAlert v-if="data.problems.length" class="mt-3" color="error" variant="subtle" icon="i-lucide-triangle-alert" :title="data.problems.length === 1 ? 'One day is not as it was written' : `${data.problems.length} parts of days are not as they were written`" data-log-problem>
        <template #description>
          <ul class="list-disc space-y-1 pl-4">
            <li v-for="p in data.problems" :key="`${p.day}${p.keptAs}`">{{ day(p.day) }}, {{ KEPT_AS[p.keptAs] }}: {{ many(p.events) }} written, {{ p.found.toLocaleString('en-GB') }} now{{ p.events === p.found ? ', not the same ones' : '' }}. Found {{ day(p.since) }}, {{ time(p.since) }}.</li>
          </ul>
          <p class="mt-2">These days are kept until they fit again, whatever the periods below say.</p>
        </template>
      </UAlert>
      <p v-else-if="data.to && data.checkedAt" class="mt-3 flex items-start gap-2 text-sm" data-log-right>
        <UIcon name="i-lucide-check" class="mt-0.5 size-4 shrink-0 text-success" />
        <span>Yes. {{ many(data.events) }} in the days {{ data.from ? `from ${day(data.from)} ` : '' }}to {{ day(data.to) }}, last checked {{ day(data.checkedAt) }}, {{ time(data.checkedAt) }}.</span>
      </p>
      <p v-else class="mt-3 text-sm text-muted">No day has been sealed yet. The first is tonight, at 02:40.</p>
      <p v-if="data.cleared" class="mt-1 text-sm text-muted">{{ many(data.cleared) }} went when their time was up.</p>
    </template>
  </section>
</template>
