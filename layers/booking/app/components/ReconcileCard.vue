<script setup lang="ts">
/**
 * System → Payments, card 7 (#312): the daily check with Paystack. Shows the
 * last 14 days' results and runs a day again on request. References,
 * amounts and statuses only.
 */
interface Problem { kind: string, reference: string, note: string, ours?: { amountPesewas: number, status: string } | null, theirs?: { amountPesewas: number, status: string } | null }
interface Run { day: string, status: string, ranBy: string, transactions: number, matched: number, settled: number, other: number, problems: Problem[], error: string | null, finishedAt: string | null }

const toast = useToast()
const cedis = (p?: number | null) => typeof p === 'number' ? `GH₵${(p / 100).toFixed(2)}` : '—'
const errMsg = (e: unknown) => {
  const x = e as { data?: { message?: string, statusMessage?: string }, message?: string } | null
  return x?.data?.message || x?.data?.statusMessage || x?.message || 'Something went wrong'
}
const { data: runs, refresh } = await useFetch<Run[]>('/api/payments/reconciliations', { default: () => [] })
const day = ref(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10))
const running = ref(false)
async function run() {
  running.value = true
  try {
    const r = await $fetch<Run>('/api/payments/reconciliations', { method: 'POST', body: { day: day.value } })
    toast.add({ title: `Checked ${r.day}`, description: r.status === 'failed' ? r.error ?? 'failed' : `${r.transactions} at Paystack, ${r.matched} matched, ${r.settled} applied, ${r.problems.length} to look at`, color: r.status === 'ok' ? 'success' : r.status === 'problems' ? 'warning' : 'error' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Check not run', description: errMsg(e), color: 'error' })
  }
  finally {
    running.value = false
  }
}
</script>

<template>
  <UCard>
    <template #header>
      <h3 class="font-semibold">7. Daily check with Paystack</h3>
      <p class="text-sm text-muted">Every night at 02:13 the site lists the day's Paystack transactions and checks each against the booking it belongs to. A payment Paystack confirmed whose notice never came is applied; anything else that disagrees is listed here.</p>
    </template>
    <div class="flex flex-wrap items-end gap-2">
      <UFormField label="Day">
        <UInput v-model="day" type="date" />
      </UFormField>
      <UButton label="Check this day now" icon="i-lucide-scan-search" :loading="running" @click="run" />
    </div>
    <p v-if="!runs?.length" class="mt-4 text-sm text-muted">No checks yet.</p>
    <div v-else class="mt-4 overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
    <table class="w-full min-w-[34rem] text-sm">
      <thead class="text-left text-muted">
        <tr><th class="py-1">Day</th><th>Result</th><th>At Paystack</th><th>Matched</th><th>Applied</th><th>Not bookings</th></tr>
      </thead>
      <tbody>
        <template v-for="r in runs" :key="r.day">
          <tr class="border-t border-default">
            <td class="py-1">{{ r.day }}</td>
            <td><UBadge :label="r.status" :color="r.status === 'ok' ? 'success' : r.status === 'problems' ? 'warning' : 'error'" /> <span class="text-xs text-muted">{{ r.ranBy === 'admin' ? 'run by hand' : '' }}</span></td>
            <td>{{ r.transactions }}</td><td>{{ r.matched }}</td><td>{{ r.settled }}</td><td>{{ r.other }}</td>
          </tr>
          <tr v-if="r.error"><td colspan="6" class="pb-2 text-error">{{ r.error }}</td></tr>
          <tr v-for="p in r.problems" :key="r.day + p.reference + p.kind">
            <td colspan="6" class="pb-1 ps-4 text-xs">
              <span class="font-mono">{{ p.reference }}</span> · {{ p.kind }} · {{ p.note }}
              <span v-if="p.ours"> · here {{ cedis(p.ours.amountPesewas) }} {{ p.ours.status }}</span>
              <span v-if="p.theirs"> · Paystack {{ cedis(p.theirs.amountPesewas) }} {{ p.theirs.status }}</span>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
    </div>
  </UCard>
</template>
