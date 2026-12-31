<script setup lang="ts">
/**
 * System → Tips (#1110, D507 to D509): places people told us of by WhatsApp,
 * the longest wait first, who sent them, and what they earned. Sys-admins
 * only. docs/manual/92-tips.md
 */
import { categoryName } from '../../../../../../shared/utils/scouts'
import { TIP_VERDICTS, TIP_WAITS } from '../../../../../../shared/utils/tips'
import type { TipsOffice } from '../../../../../../server/utils/tips'
import type { tipPayouts } from '../../../../../../server/utils/tipPayouts'

const route = useRoute()
const toast = useToast()
const base = computed(() => `/admin/${route.params.tenant_slug}/system/tips`)
const { data, error, refresh } = await useFetch<TipsOffice & { payouts: Awaited<ReturnType<typeof tipPayouts>> }>('/api/admin/tips', { key: 'admin-tips' })
type Line = TipsOffice['waiting'][number]
type Payout = NonNullable<typeof data.value>['payouts'][number]
const money = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0 })}`
const day = (iso: string) => formatDate(new Date(`${iso.slice(0, 10)}T00:00:00Z`), { day: 'numeric', month: 'short', timeZone: 'UTC' })
const waited = (l: Line) => l.waited === 0 ? 'Today' : `${l.waited} ${l.waited === 1 ? 'day' : 'days'}`
const brought = (l: Line) => [l.hasPin && 'a pin', l.hasPhoto && 'a photo', l.hasPhone && 'a phone number'].filter(Boolean).join(', ') || 'only its name'
const kindOf = (l: Line) => l.category ? categoryName(l.category, data.value!.categories) : 'Not said what it is'
const failed = (e: unknown) => toast.add({ title: 'Not saved', description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' })

const busy = ref('')
async function payAs(id: string, payeeId: string) {
  busy.value = id
  try {
    await $fetch(`/api/admin/tips/spotters/${id}`, { method: 'PUT', body: { payeeId: payeeId === 'credit' ? null : payeeId } })
    toast.add({ title: payeeId === 'credit' ? 'Their rewards are trip credit' : 'Their rewards go on the payout list', color: 'success' })
    await refresh()
  }
  catch (e) { failed(e) }
  finally { busy.value = '' }
}
const ways = computed(() => [{ value: 'credit', label: 'Trip credit' }, ...(data.value?.payees ?? []).map(p => ({ value: p.id, label: `Cash to ${p.name}` }))])

const paying = ref<Payout | null>(null)
const reference = ref('')
async function pay() {
  const p = paying.value!
  busy.value = p.id
  try {
    await $fetch(`/api/admin/tips/payouts/${p.id}/paid`, { method: 'POST', body: { reference: reference.value.trim(), expectPesewas: p.toPayPesewas } })
    toast.add({ title: `${p.code} marked paid`, color: 'success' })
    paying.value = null
    await refresh()
  }
  catch (e) { failed(e) }
  finally { busy.value = '' }
}
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Tips</h1>
      <p class="max-w-3xl text-sm text-muted">Places people told us of by WhatsApp. Look at each one, then say what it is: whoever sent it hears from us, and earns something only when it is new.</p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data">
      <UAlert v-if="!data.on" color="neutral" variant="subtle" icon="i-lucide-power-off" title="Tips are off" description="Nobody's message is taken as a tip, and nothing is given or sent. Switch them on in the settings below." />
      <p class="text-sm text-muted">
        Given this month: <b class="text-highlighted">{{ money(data.givenPesewas) }}</b> of {{ money(data.monthPesewas) }}.
        <template v-if="data.limitDays != null">We answer within {{ data.limitDays }} {{ data.limitDays === 1 ? 'day' : 'days' }} (rule R24).</template>
      </p>

      <UCard>
        <template #header><h2 class="font-semibold text-highlighted">Waiting for an answer ({{ data.waiting.length }})</h2></template>
        <p v-if="!data.waiting.length" class="text-sm text-muted">Nothing waits. A tip comes here as soon as somebody sends one.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="l in data.waiting" :key="l.id" class="first:-mt-2 last:-mb-2">
            <NuxtLink :to="`${base}/${l.id}`" class="-mx-2 grid gap-x-4 gap-y-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary sm:grid-cols-[minmax(0,1fr)_14rem_8rem] sm:items-center">
              <span class="min-w-0"><span class="block break-words font-medium text-highlighted">{{ l.name }}</span><span class="block text-sm text-muted">{{ kindOf(l) }} · from {{ l.spotter }}<template v-if="l.partner">, {{ l.partner }}</template></span></span>
              <span class="text-sm text-muted">With {{ brought(l) }}</span>
              <span class="flex flex-wrap items-center gap-2 text-sm sm:justify-end"><UBadge v-if="l.late" label="Late" color="warning" variant="subtle" /><span class="tabular-nums text-highlighted"><span class="sr-only">Has waited </span>{{ waited(l) }}</span></span>
            </NuxtLink>
          </li>
        </ul>
      </UCard>

      <UCard v-if="data.done.length">
        <template #header><h2 class="font-semibold text-highlighted">Answered lately</h2></template>
        <ul class="divide-y divide-default">
          <li v-for="l in data.done" :key="l.id" class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
            <NuxtLink :to="`${base}/${l.id}`" class="min-w-0 break-words font-medium text-highlighted hover:underline">{{ l.name }}</NuxtLink>
            <span class="text-sm text-muted">{{ TIP_VERDICTS[l.verdict!].label }}, {{ day(l.answeredOn!) }}</span>
          </li>
        </ul>
      </UCard>

      <UCard v-if="data.spotters.length">
        <template #header>
          <h2 class="font-semibold text-highlighted">Who sent them</h2>
          <p class="text-sm text-muted">Over {{ data.maxPercent }}% bad tips, somebody's rewards wait (rule R25). A bad one is a place we knew, one that wasn't there, or their own business.</p>
        </template>
        <ul class="divide-y divide-default">
          <li v-for="s in data.spotters" :key="s.id" class="grid gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_14rem] sm:items-center">
            <span class="min-w-0"><span class="block break-words font-medium text-highlighted">{{ s.name }}</span><span class="block text-sm text-muted">{{ s.tips }} {{ s.tips === 1 ? 'tip' : 'tips' }}, {{ s.bad }} bad of {{ s.judged }} answered <UBadge v-if="s.held" label="Rewards held" color="warning" variant="subtle" /></span></span>
            <span class="text-sm text-muted">{{ money(s.givenPesewas) }} given this month<template v-if="s.waitingPesewas">, {{ money(s.waitingPesewas) }} waits<template v-if="s.waits">: {{ TIP_WAITS[s.waits].office.toLowerCase() }}</template></template></span>
            <USelect v-if="data.cash && !s.forgotten" :model-value="s.payeeId ?? 'credit'" :items="ways" :aria-label="`How ${s.name} is paid`" :loading="busy === s.id" class="w-full" @update:model-value="v => payAs(s.id, String(v))" />
          </li>
        </ul>
      </UCard>

      <UCard v-if="data.payouts.length">
        <template #header><h2 class="font-semibold text-highlighted">Rewards in cash</h2><p class="text-sm text-muted">On 82Brands' own payout list, built every Monday. Send the mobile money yourself, then write its reference here.</p></template>
        <ul class="divide-y divide-default">
          <li v-for="p in data.payouts" :key="p.id" class="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div class="min-w-0 text-sm">
              <p class="font-medium text-highlighted">{{ p.payee }} · {{ money(p.toPayPesewas) }}</p>
              <p class="text-muted">{{ p.code }}<template v-if="p.withheldPesewas">, {{ money(p.withheldPesewas) }} tax withheld from {{ money(p.duePesewas) }}</template></p>
              <ul class="mt-1 text-muted"><li v-for="(l, i) in p.lines" :key="i">{{ l.label }}: {{ money(l.amountPesewas) }}</li></ul>
            </div>
            <UButton v-if="p.status === 'owed' && data.cash && p.toPayPesewas > 0" label="Mark paid" size="sm" color="neutral" variant="outline" :aria-label="`Mark ${p.code} paid`" @click="reference = ''; paying = p" />
            <span v-else class="text-sm text-muted">{{ p.status === 'paid' ? `Paid ${day(p.paidAt!)}, ${p.reference}` : 'Rewards in cash are off' }}</span>
          </li>
        </ul>
      </UCard>

      <AdminRuleSettings group="tips" @saved="refresh" />
    </template>

    <UModal :open="!!paying" title="Mark it paid?" :description="paying ? `${paying.code}: ${money(paying.toPayPesewas)} to ${paying.payee}. Send it by mobile money first.` : ''" @update:open="v => { if (!v) paying = null }">
      <template #body><UFormField label="Mobile-money reference" help="4 to 40 letters, digits, dots or dashes."><UInput v-model="reference" class="w-full" /></UFormField></template>
      <template #footer><UButton label="Mark paid" :disabled="!/^[A-Za-z0-9._-]{4,40}$/.test(reference.trim())" :loading="busy === paying?.id" @click="pay" /><UButton label="Not yet" color="neutral" variant="ghost" @click="paying = null" /></template>
    </UModal>
  </div>
</template>
