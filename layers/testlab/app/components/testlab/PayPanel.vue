<script setup lang="ts">
/**
 * System → Test Lab → Pay (#282, D64): the rates, and each month's payout
 * list from accepted reports, with a CSV for paying by mobile money. Rates
 * are estimates from Finance until Josh agrees them.
 */
import type { LabPaySettings } from '../../../shared/utils/labPay'
import { cedis } from '../../../../booking/shared/utils/receipt'

interface Line { testerId: string, name?: string, momoName?: string | null, momoNumber?: string | null, momoNetwork?: string | null, verifiedMinutes: number, newIssues: number, basePesewas: number, bonusPesewas: number, totalPesewas: number, overHours: boolean }
interface Pay { month: string, lines: Line[], totalPesewas: number, overCap: boolean, settings: LabPaySettings }

const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback
const thisMonth = new Date().toISOString().slice(0, 7)
const month = ref(thisMonth)
const { data: pay, refresh } = await useFetch<Pay>('/api/admin/lab/pay', { query: { month }, watch: [month] })
const { data: settings, refresh: refreshSettings } = await useFetch<{ pay: LabPaySettings, defaults: LabPaySettings }>('/api/admin/lab/settings')

/* Rates on screen in cedis; stored in pesewas */
const form = reactive({ rate: 0, bonus: 0, bonusCapPercent: 0, hoursPerTester: 0, monthlyCap: 0, verifiedFactor: 1.5 })
watch(settings, (s) => {
  if (!s) return
  Object.assign(form, { rate: s.pay.ratePesewas / 100, bonus: s.pay.bonusPesewas / 100, bonusCapPercent: s.pay.bonusCapPercent, hoursPerTester: s.pay.hoursPerTester, monthlyCap: s.pay.monthlyCapPesewas / 100, verifiedFactor: s.pay.verifiedFactor })
}, { immediate: true })
const saving = ref(false)
async function save() {
  saving.value = true
  try {
    await $fetch('/api/admin/lab/settings', {
      method: 'PUT',
      body: { ratePesewas: Math.round(form.rate * 100), bonusPesewas: Math.round(form.bonus * 100), bonusCapPercent: Number(form.bonusCapPercent), hoursPerTester: Number(form.hoursPerTester), monthlyCapPesewas: Math.round(form.monthlyCap * 100), verifiedFactor: Number(form.verifiedFactor) }
    })
    toast.add({ title: 'Rates saved', color: 'success' })
    await Promise.all([refreshSettings(), refresh()])
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not save the rates'), color: 'error' })
  }
  finally {
    saving.value = false
  }
}
const shift = (m: string, by: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7) }
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const hm = (m: number) => `${Math.floor(m / 60)} h ${m % 60} min`
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1">
            <UButton variant="ghost" icon="i-lucide-chevron-left" aria-label="Previous month" @click="month = shift(month, -1)" />
            <h2 class="font-semibold">{{ monthLabel(month) }}</h2>
            <UButton variant="ghost" icon="i-lucide-chevron-right" aria-label="Next month" :disabled="month >= thisMonth" @click="month = shift(month, 1)" />
          </div>
          <UButton v-if="pay?.lines.length" :to="`/api/admin/lab/pay?month=${month}&format=csv`" external download label="Download CSV" icon="i-lucide-download" variant="outline" />
        </div>
      </template>
      <p v-if="!pay?.lines.length" class="text-sm text-muted">No reports accepted in this month.</p>
      <div v-else class="space-y-3">
        <UAlert v-if="pay.overCap" color="error" variant="soft" icon="i-lucide-triangle-alert" :title="`Over the monthly cap of ${cedis(pay.settings.monthlyCapPesewas)}`" description="Agree it with Finance before paying, or hold some of it to next month." />
        <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Table, scrolls sideways">
          <table class="w-full text-sm">
            <thead class="text-left text-muted"><tr><th class="py-1 pr-3">Tester</th><th class="pr-3">MoMo</th><th class="pr-3">Verified time</th><th class="pr-3">For time</th><th class="pr-3">Bonus</th><th class="pr-3">Total</th></tr></thead>
            <tbody>
              <tr v-for="l in pay.lines" :key="l.testerId" class="border-t border-default">
                <td class="py-1 pr-3">{{ l.name }}</td>
                <td class="pr-3">{{ l.momoNumber ? `${l.momoName ?? ''} ${l.momoNumber} ${(l.momoNetwork ?? '').toUpperCase()}` : 'Not given' }}</td>
                <td class="pr-3" :class="l.overHours ? 'text-error' : ''">{{ hm(l.verifiedMinutes) }}<span v-if="l.overHours"> (over {{ pay.settings.hoursPerTester }} h)</span></td>
                <td class="pr-3">{{ cedis(l.basePesewas) }}</td>
                <td class="pr-3">{{ cedis(l.bonusPesewas) }} ({{ l.newIssues }})</td>
                <td class="pr-3 font-medium">{{ cedis(l.totalPesewas) }}</td>
              </tr>
              <tr class="border-t border-default font-semibold"><td class="py-1" colspan="5">All testers</td><td>{{ cedis(pay.totalPesewas) }}</td></tr>
            </tbody>
          </table>
        </div>
        <p class="text-xs text-muted">Before any tax the accountant says to withhold (#59). Pay from 82Brands' account, never the Senchi build money.</p>
      </div>
    </UCard>

    <UCard>
      <template #header><h2 class="font-semibold">Rates</h2><p class="text-sm text-muted">Estimates from Finance until agreed. Changes apply to this month's list at once.</p></template>
      <div class="space-y-3">
        <UFormField label="Per verified hour (GH₵)"><UInput v-model="form.rate" type="number" step="0.5" min="1" class="w-32" /></UFormField>
        <UFormField label="Bonus per new issue (GH₵)"><UInput v-model="form.bonus" type="number" step="0.5" min="0" class="w-32" /></UFormField>
        <UFormField label="Bonus at most (% of the month's base)"><UInput v-model="form.bonusCapPercent" type="number" min="0" max="100" class="w-32" /></UFormField>
        <UFormField label="Hours per tester a month"><UInput v-model="form.hoursPerTester" type="number" min="1" class="w-32" /></UFormField>
        <UFormField label="All testers, per month (GH₵)"><UInput v-model="form.monthlyCap" type="number" step="50" min="0" class="w-32" /></UFormField>
        <UFormField label="Verified time at most (× the expected time)"><UInput v-model="form.verifiedFactor" type="number" step="0.1" min="1" max="3" class="w-32" /></UFormField>
        <UButton label="Save rates" icon="i-lucide-check" :loading="saving" @click="save" />
      </div>
    </UCard>
  </div>
</template>
