<script setup lang="ts">
/**
 * System → Hunts → By the ticket (#1114, D517): put a public hunt on sale for
 * one day, see how many have paid and what is decided when, and call one off.
 * What still stops it is asked of the server as the form changes. Selling and
 * calling off need two-step sign-in: both send money back later. Sys-admins
 * only. docs/manual/39-go-hunts.md
 */
import { decideAt, momentWords, promiseWords } from '../../../../../../shared/utils/huntTicket'
import type { HuntTicketRules } from '../../../../../../shared/utils/huntTicketRules'
import type { TicketForAdmin } from '../../../../../../server/utils/huntTicketData'

const toast = useToast()
const route = useRoute()
const { data, refresh } = await useFetch<{ tickets: TicketForAdmin[], products: Array<{ id: string, label: string }>, rules: HuntTicketRules }>('/api/admin/hunts/tickets')
const open = computed(() => data.value?.rules.open === 'on')
const products = computed(() => (data.value?.products ?? []).map(p => ({ value: p.id, label: p.label })))

const f = reactive({ product: '', date: '', from: '10:00', to: '12:00', least: data.value?.rules.least ?? 8, most: data.value?.rules.most ?? 24, ifShort: (data.value?.rules.ifShort ?? 'refund') as 'move' | 'refund', moveTo: '', agreed: false, prize: '' })
const ask = computed(() => ({ ...f, least: Number(f.least) || 0, most: Number(f.most) || 0 }))
const promise = computed(() => {
  const days = f.ifShort === 'move' ? [f.date, f.moveTo] : [f.date]
  if (days.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d)) || !/^\d{2}:\d{2}$/.test(f.from)) return null
  return promiseWords({ least: ask.value.least, decideAt: decideAt(f.date, f.from, data.value!.rules.cutoffHours), ifShort: f.ifShort, moveTo: f.moveTo || null })
})

const blockers = ref<string[] | null>(null)
const problem = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
let asked = 0
watch(ask, () => {
  clearTimeout(timer)
  blockers.value = null
  const mine = ++asked
  if (!f.product) return
  timer = setTimeout(async () => {
    try {
      const r = await $fetch<{ blockers: string[] }>('/api/admin/hunts/tickets/check', { method: 'POST', body: ask.value })
      if (mine !== asked) return
      blockers.value = r.blockers
      problem.value = ''
    }
    catch (e) {
      if (mine === asked) problem.value = asApiError(e)?.data?.statusMessage ?? 'Could not check it'
    }
  }, 350)
}, { deep: true })
onBeforeUnmount(() => clearTimeout(timer))

const selling = ref(false)
async function sell() {
  selling.value = true
  try {
    await $fetch('/api/admin/hunts/tickets', { method: 'POST', body: ask.value })
    toast.add({ title: 'Its day is set', description: 'If its product isn\'t on sale yet, put it on sale in Catalogue now. It is decided by itself at the cutoff.', color: 'success' })
    Object.assign(f, { product: '', date: '', moveTo: '', agreed: false, prize: '' })
    await refresh()
  }
  catch (e) {
    const d = asApiError(e)?.data as { statusMessage?: string, message?: string, data?: { blockers?: string[] } } | undefined
    if (d?.data?.blockers) blockers.value = d.data.blockers
    toast.add({ title: d?.statusMessage ?? 'Could not put it on sale', description: d?.data?.blockers ? undefined : d?.message, color: 'error' })
  }
  selling.value = false
}

const off = ref<TicketForAdmin | null>(null)
const reason = ref('')
const offBusy = ref(false)
async function callOff() {
  if (!off.value) return
  offBusy.value = true
  try {
    await $fetch(`/api/admin/hunts/tickets/${off.value.id}/off`, { method: 'POST', body: { reason: reason.value, players: off.value.sold, confirm: true } })
    toast.add({ title: 'Called off', description: 'Everyone is refunded in full and told within a few minutes.', color: 'success' })
    off.value = null
    reason.value = ''
  }
  catch (e) {
    const d = asApiError(e)?.data as { statusMessage?: string, message?: string } | undefined
    toast.add({ title: d?.statusMessage ?? 'Could not call it off', description: d?.message === d?.statusMessage ? undefined : d?.message, color: 'error' })
  }
  await refresh()
  if (off.value) off.value = data.value?.tickets.find(t => t.id === off.value!.id) ?? null
  offBusy.value = false
}

const keeping = ref('')
async function keep(t: TicketForAdmin, code: string) {
  keeping.value = code
  try {
    await $fetch(`/api/admin/hunts/tickets/${t.id}/keep`, { method: 'POST', body: { code, confirm: true } })
    toast.add({ title: `${code} keeps its ticket`, color: 'success' })
  }
  catch (e) { toast.add({ title: asApiError(e)?.data?.statusMessage ?? 'Could not give the ticket back', color: 'error' }) }
  await refresh()
  keeping.value = ''
}

const STATES = { on_sale: { label: 'On sale', color: 'info' }, going: { label: 'Goes ahead', color: 'success' }, moving: { label: 'Moving', color: 'warning' }, refunding: { label: 'Refunding', color: 'warning' }, refunded: { label: 'Refunded', color: 'neutral' } } as const
const day = (d: string) => formatDate(new Date(`${d}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
function next(t: TicketForAdmin): string {
  if (t.calledOff) return `Called off: ${t.calledOff}`
  if (t.status === 'on_sale') return `Decided ${momentWords(new Date(t.decideAt))}. Fewer than ${t.least}: ${t.ifShort === 'move' ? `it moves to ${day(t.moveTo!)}` : 'everyone is refunded'}.`
  if (t.status === 'going') return `${t.soldThen} had paid when it was decided.`
  return `${t.soldThen} of the ${t.least} it needed had paid.`
}
const hunts = computed(() => route.path.replace(/\/[^/]+\/?$/, ''))
</script>

<template>
  <div class="space-y-6 p-4 sm:p-6">
    <div>
      <UButton label="Hunts" icon="i-lucide-arrow-left" color="neutral" variant="link" class="px-0" :to="hunts" />
      <h1 class="text-xl font-semibold text-highlighted">Hunts by the ticket</h1>
      <p class="max-w-3xl text-sm text-muted">
        A public hunt on one day, sold per player at its product's price. When too few have paid by the cutoff, everyone is moved to a second day or refunded in full, by itself. What you promise here can't be changed once it is on sale.
      </p>
    </div>

    <UAlert v-if="!open" color="neutral" variant="subtle" icon="i-lucide-circle-off" title="Selling hunts by the ticket is off" description="Switch it on in System → Planner, Hunts by the ticket. A hunt already on sale is still decided." />

    <div v-if="open" class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <UCard>
        <template #header><h2 class="font-semibold">Put a hunt on sale</h2></template>
        <p v-if="!products.length" class="text-sm text-muted">Add a product for it first: an experience priced per person, with a trail on foot and no start times.</p>
        <div v-else class="space-y-4">
          <UFormField label="Sold as" help="An experience of its own, priced per person, with its trail written and no start times. Leave it off sale until this is done."><USelect v-model="f.product" :items="products" placeholder="Choose a product" class="w-full" /></UFormField>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <UFormField label="Day"><UInput v-model="f.date" type="date" class="w-full" /></UFormField>
            <UFormField label="Starts"><UInput v-model="f.from" type="time" class="w-full" /></UFormField>
            <UFormField label="Ends"><UInput v-model="f.to" type="time" class="w-full" /></UFormField>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Least players"><UInputNumber v-model="f.least" :min="2" :max="60" class="w-full" /></UFormField>
            <UFormField label="Most players"><UInputNumber v-model="f.most" :min="2" :max="60" class="w-full" /></UFormField>
          </div>
          <UFormField label="The prize, in your words" hint="Optional" help="On its page, before anyone buys."><UInput v-model="f.prize" maxlength="120" placeholder="Lunch for the winning team" class="w-full" /></UFormField>
          <UFormField label="When too few have paid by the cutoff">
            <URadioGroup v-model="f.ifShort" :items="[{ value: 'refund', label: 'Refund everyone in full' }, { value: 'move', label: 'Move everyone to a second day' }]" />
          </UFormField>
          <template v-if="f.ifShort === 'move'">
            <UFormField label="The second day" help="Same times. It is counted again before that day: short again, everyone is refunded."><UInput v-model="f.moveTo" type="date" class="w-full" /></UFormField>
            <UCheckbox v-model="f.agreed" label="Whoever runs it has agreed to both days" />
          </template>
        </div>
      </UCard>

      <UCard class="self-start lg:sticky lg:top-4">
        <template #header><h2 class="font-semibold">Before it goes on sale</h2></template>
        <div role="status">
          <p v-if="problem" class="text-sm text-error">{{ problem }}</p>
          <p v-else-if="!f.product" class="text-sm text-muted">Choose a product to begin.</p>
          <p v-else-if="!blockers" class="text-sm text-muted">Checking…</p>
          <ul v-else-if="blockers.length" class="space-y-2 text-sm">
            <li v-for="b in blockers" :key="b" class="flex gap-2"><UIcon name="i-lucide-circle-dashed" class="mt-0.5 shrink-0" />{{ b }}</li>
          </ul>
          <p v-else class="flex gap-2 text-sm"><UIcon name="i-lucide-circle-check" class="mt-0.5 shrink-0 text-success" />Nothing in the way.</p>
        </div>
        <div v-if="promise" class="mt-4 border-t border-default pt-4">
          <p class="text-sm font-medium">What buyers are promised</p>
          <p class="text-sm text-muted">{{ promise }}</p>
        </div>
        <template #footer><UButton block label="Put it on sale" :loading="selling" :disabled="!blockers || blockers.length > 0" @click="sell" /></template>
      </UCard>
    </div>

    <section class="space-y-3" aria-labelledby="tickets-h">
      <h2 id="tickets-h" class="font-semibold">On sale and before</h2>
      <p v-if="!data?.tickets.length" class="text-sm text-muted">None yet.</p>
      <UCard v-for="t in data?.tickets" :key="t.id">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <p class="font-medium text-highlighted">{{ t.product }} <UBadge :label="STATES[t.status].label" :color="STATES[t.status].color" variant="subtle" class="ml-1" /></p>
            <p class="text-sm text-muted">{{ day(t.onDate) }}, {{ t.starts }} to {{ t.ends }} · {{ t.host }}<template v-if="t.movedFrom"> · moved from {{ day(t.movedFrom) }}</template></p>
            <p class="text-sm">{{ t.sold }} paid, {{ t.held }} paying now, least {{ t.least }}, most {{ t.most }}</p>
            <p v-if="!t.published && (t.status === 'on_sale' || t.status === 'going')" class="text-sm font-medium">Nobody can buy yet: put its product on sale in Catalogue.</p>
            <p class="text-sm">{{ next(t) }}</p>
            <p v-if="t.status === 'going' && !t.hunt && !t.started" class="text-sm font-medium">Nobody can join a team yet: name its marshals and open the hunt.</p>
            <p v-else-if="t.status === 'going' && !t.hunt" class="text-sm font-medium">Nobody opened it, so nobody could join. If it wasn't played, cancel each booking with a full refund.</p>
            <div v-for="code in t.askedBack" :key="code" class="flex flex-wrap items-center gap-2 text-sm">
              <span>{{ code }} asked for their money back: cancel the booking.</span>
              <UButton v-if="(t.status === 'on_sale' || t.status === 'going') && !t.started" label="They keep their ticket" size="xs" color="neutral" variant="outline" :loading="keeping === code" @click="keep(t, code)" />
            </div>
            <p v-if="t.left" class="text-sm">{{ t.left }} {{ t.left === 1 ? 'booking' : 'bookings' }} still to go through.</p>
            <p v-if="t.byHand.length" class="text-sm">For a person to do: {{ t.byHand.join(', ') }}. System → Payments, card 8, says why.</p>
          </div>
          <div class="flex flex-wrap gap-2">
          <UButton v-if="t.status === 'going' && !t.hunt && !t.started" label="Open the hunt" icon="i-lucide-flag" :to="{ path: hunts, query: { ticket: t.id } }" />
          <UButton v-else-if="t.hunt" label="Cards" icon="i-lucide-printer" color="neutral" variant="outline" :to="`${hunts}/${t.hunt}`" />
          <UButton v-if="(t.status === 'on_sale' || t.status === 'going') && !t.started" label="Call it off" color="error" variant="outline" @click="off = t" />
          </div>
        </div>
      </UCard>
    </section>

    <UModal :open="!!off" :title="`Call off ${off?.product ?? 'the hunt'}?`" :description="off ? `${off.sold} players have paid. Every one of them is refunded in full, and told why. It can't be put back.` : ''" @update:open="v => { if (!v) off = null }">
      <template #body><UFormField label="Why" help="The ticket holders read it. Don't name anyone."><UInput v-model="reason" maxlength="160" placeholder="Heavy rain is forecast all day" class="w-full" /></UFormField></template>
      <template #footer>
        <UButton :label="`Call it off and refund ${off?.sold ?? 0}`" color="error" :loading="offBusy" :disabled="reason.trim().length < 5" @click="callOff" />
        <UButton label="Keep it" color="neutral" variant="ghost" @click="off = null" />
      </template>
    </UModal>
  </div>
</template>
