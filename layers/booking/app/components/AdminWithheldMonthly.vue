<script setup lang="ts">
/**
 * Withheld for GRA (#555, D216), on System → Taxes: what 82Brands held back
 * from each payee each month, paid payouts and affiliate payments together,
 * with the day it must reach GRA and a CSV for Finance. Payees and amounts
 * only, never a guest or a booking. Sys-admins (the API checks).
 */
import { fetchProblem, staffCedis } from '../../shared/utils/staff'
import { tidyPayeeTin, type WithheldCell, type WithheldMonth } from '../../shared/utils/withheld'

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
const noTin = (m: WithheldMonth) => m.payees.filter(p => !p.tin).length

/* Each payee's TIN or Ghana Card PIN for the return (#606, D257): a sys-admin with two-step sign-in sets it */
const toast = useToast()
const editing = ref<WithheldCell | null>(null)
const editOpen = computed({ get: () => !!editing.value, set: (v: boolean) => { if (!v) editing.value = null } })
const tinText = ref('')
const tinProblem = computed(() => tinText.value.trim() && !tidyPayeeTin(tinText.value) ? 'A TIN (C0012345678) or a Ghana Card PIN (GHA-123456789-0)' : null)
function editTin(p: WithheldCell) {
  editing.value = p
  tinText.value = p.tin ?? ''
}
const saving = ref(false)
async function saveTin() {
  if (!editing.value) return
  saving.value = true
  try {
    await $fetch('/api/admin/payees/tin', { method: 'PUT', body: { kind: editing.value.payeeKind, id: editing.value.payeeId, tin: tinText.value.trim() || null } })
    toast.add({ title: tinText.value.trim() ? 'TIN saved' : 'TIN cleared', description: `${editing.value.payee}, on every month's list and CSV.`, color: 'success' })
    editing.value = null
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    saving.value = false
  }
}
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
        <p v-if="m.payees.length && noTin(m)" class="px-3 py-2 text-sm text-warning">{{ noTin(m) === 1 ? '1 payee has' : `${noTin(m)} payees have` }} no TIN yet. Add their TIN or Ghana Card PIN before filing: GRA's return asks for it.</p>
        <div v-if="m.payees.length" class="overflow-x-auto" tabindex="0" role="region" :aria-label="`${monthLabel(m.month)}: payees, scrolls sideways`">
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted">
              <tr><th class="px-3 py-1 font-normal">Payee</th><th class="px-3 py-1 font-normal">TIN</th><th class="px-3 py-1 text-right font-normal">Payments</th><th class="px-3 py-1 text-right font-normal">Withheld on</th><th class="px-3 py-1 text-right font-normal">Rate</th><th class="px-3 py-1 text-right font-normal">Withheld</th></tr>
            </thead>
            <tbody>
              <tr v-for="p in m.payees" :key="p.payeeKind + p.payeeId" class="border-t border-default">
                <td class="min-w-36 px-3 py-1">{{ p.payee }}<span v-if="p.payeeKind === 'affiliate'" class="text-muted"> · {{ p.scout ? 'scout' : 'affiliate' }}</span></td>
                <td class="whitespace-nowrap px-3 py-1">
                  <span v-if="p.tin" class="tabular-nums">{{ p.tin }}</span>
                  <UButton size="xs" variant="link" class="px-1" :color="p.tin ? 'neutral' : 'warning'" :label="p.tin ? 'Change' : 'Add TIN'" :aria-label="`${p.tin ? 'Change' : 'Add'} ${p.payee}'s TIN`" @click="editTin(p)" />
                </td>
                <td class="px-3 py-1 text-right tabular-nums">{{ p.payments }}</td>
                <td class="px-3 py-1 text-right tabular-nums">{{ staffCedis(p.duePesewas) }}</td>
                <td class="px-3 py-1 text-right tabular-nums">{{ rates(p.ratesBp) }}</td>
                <td class="px-3 py-1 text-right tabular-nums">{{ staffCedis(p.withheldPesewas) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <UModal v-model:open="editOpen" :title="`${editing?.payee ?? ''}'s TIN`" description="A TIN (a company's, C0012345678) or a Ghana Card PIN (a person's, GHA-123456789-0), as GRA's withholding return asks. Leave it empty to clear it.">
      <template #body>
        <UFormField label="TIN or Ghana Card PIN" name="payee-tin" :error="tinProblem ?? undefined">
          <UInput v-model="tinText" class="w-full" maxlength="20" autocomplete="off" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="editing = null" />
          <UButton label="Save" :loading="saving" :disabled="!!tinProblem" @click="saveTin" />
        </div>
      </template>
    </UModal>
  </section>
</template>
