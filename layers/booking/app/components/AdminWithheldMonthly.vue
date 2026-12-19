<script setup lang="ts">
/**
 * Withheld for GRA (#555, D216), on System → Taxes: what 82Brands held back
 * from each payee each month, paid payouts and affiliate payments together,
 * with the day it must reach GRA and a CSV for Finance. Payees and amounts
 * only, never a guest or a booking. Sys-admins (the API checks).
 */
import { staffCedis } from '../../shared/utils/staff'
import type { WithheldMonth } from '../../shared/utils/withheld'

const monthOf = (back: number) => {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - back)
  return d.toISOString().slice(0, 7)
}
const from = ref(monthOf(2))
const to = ref(monthOf(0))
const valid = computed(() => /^\d{4}-\d{2}$/.test(from.value) && /^\d{4}-\d{2}$/.test(to.value) && from.value <= to.value)
const query = computed(() => ({ from: from.value, to: to.value }))
// Fetched only for a range that makes sense: From after To asks nothing of the server
const { data, error, status, refresh } = await useFetch<{ months: WithheldMonth[] }>('/api/admin/withheld', { query, immediate: valid.value, watch: false, key: 'admin-withheld' })
watch(query, () => { if (valid.value) refresh() })
const csvUrl = computed(() => `/api/admin/withheld?from=${from.value}&to=${to.value}&format=csv`)
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const rates = (bp: number[]) => bp.map(r => percentOf(r)).join(', ')
</script>

<template>
  <section class="space-y-2" aria-labelledby="withheld-h">
    <h2 id="withheld-h" class="text-sm font-semibold text-highlighted">Withheld for GRA</h2>
    <p class="text-sm text-muted">What was held back from each payee in a month, from payouts paid and affiliate payments that had tax withheld: file and remit it to GRA by the 15th of the next month. A partner that is also an affiliate is one payee.</p>
    <div class="flex flex-wrap items-end gap-2">
      <UFormField label="From" name="withheld-from">
        <UInput v-model="from" type="month" class="w-40" />
      </UFormField>
      <UFormField label="To" name="withheld-to">
        <UInput v-model="to" type="month" class="w-40" />
      </UFormField>
      <UButton :to="csvUrl" external label="CSV" icon="i-lucide-sheet" color="neutral" variant="outline" :disabled="!valid" />
    </div>
    <p v-if="!valid" class="text-sm text-warning">Choose a From month on or before the To month.</p>
    <UAlert v-else-if="error" color="error" variant="subtle" title="Could not load what was withheld" :description="error.statusMessage || error.message" />
    <USkeleton v-else-if="status === 'pending'" class="h-24 w-full" />
    <div v-else-if="valid" class="space-y-3">
      <div v-for="m in data?.months ?? []" :key="m.month" class="rounded-lg border border-default">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-default px-3 py-2 text-sm">
          <span class="font-medium text-highlighted">{{ monthLabel(m.month) }}</span>
          <span><span class="text-muted">remit by {{ m.remitBy }} ·</span> <span class="font-medium tabular-nums">{{ staffCedis(m.withheldPesewas) }}</span></span>
        </div>
        <p v-if="!m.payees.length" class="px-3 py-2 text-sm text-muted">Nothing withheld.</p>
        <table v-else class="w-full text-sm">
          <thead class="text-left text-xs text-muted">
            <tr><th class="px-3 py-1 font-normal">Payee</th><th class="px-3 py-1 text-right font-normal">Payments</th><th class="px-3 py-1 text-right font-normal">Withheld on</th><th class="px-3 py-1 text-right font-normal">Rate</th><th class="px-3 py-1 text-right font-normal">Withheld</th></tr>
          </thead>
          <tbody>
            <tr v-for="p in m.payees" :key="p.payeeKind + p.payeeId" class="border-t border-default">
              <td class="px-3 py-1">{{ p.payee }}<span v-if="p.payeeKind === 'affiliate'" class="text-muted"> · affiliate</span></td>
              <td class="px-3 py-1 text-right tabular-nums">{{ p.payments }}</td>
              <td class="px-3 py-1 text-right tabular-nums">{{ staffCedis(p.duePesewas) }}</td>
              <td class="px-3 py-1 text-right tabular-nums">{{ rates(p.ratesBp) }}</td>
              <td class="px-3 py-1 text-right tabular-nums">{{ staffCedis(p.withheldPesewas) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
