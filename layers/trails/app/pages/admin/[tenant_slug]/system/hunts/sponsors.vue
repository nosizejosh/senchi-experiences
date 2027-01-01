<script setup lang="ts">
/**
 * System → Hunts → Sponsors (#1114, D518): who may sponsor a hunt, what name
 * and logo players may see, which hunt it pays for and where its name goes,
 * its money when it arrives, and the counts to send it afterwards. Sys-admins
 * only; switching one on and writing down money need two-step sign-in.
 * docs/manual/39-go-hunts.md
 */
import { sponsorMonthsText } from '../../../../../../shared/utils/sponsorInvoice'
import { SPONSOR_KINDS, SPONSOR_PLACES, reportWords, type SponsorKind } from '../../../../../../shared/utils/sponsor'
import type { SponsorForAdmin, sponsorPage } from '../../../../../../server/utils/sponsorData'
import { fetchProblem, staffCedis } from '../../../../../../../booking/shared/utils/staff'

type Page = Awaited<ReturnType<typeof sponsorPage>>
type Sponsored = Page['sponsored'][number]
const toast = useToast()
const route = useRoute()
const { data, refresh } = await useFetch<Page>('/api/admin/hunts/sponsors')
const back = computed(() => route.path.replace(/\/[^/]+\/?$/, ''))
const day = (d: string) => formatDate(new Date(`${d}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

const busy = ref('')
/** Runs one change, says how it went and reads the page again */
async function act(key: string, done: string, run: () => Promise<unknown>) {
  busy.value = key
  try {
    await run()
    toast.add({ title: done, color: 'success' })
    await refresh()
    return true
  }
  catch (e) {
    toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' })
    return false
  }
  finally {
    busy.value = ''
  }
}

const kinds = Object.entries(SPONSOR_KINDS).map(([value, label]) => ({ value: value as SponsorKind, label }))
const editing = ref<string | null>(null)
const s = reactive({ kind: 'brand' as SponsorKind, name: '', line: '', logoUrl: '' })
function edit(x: SponsorForAdmin | null) {
  editing.value = x?.id ?? null
  Object.assign(s, { kind: x?.kind ?? 'brand', name: x?.name ?? '', line: x?.line ?? '', logoUrl: x?.logoUrl ?? '' })
}
async function save() {
  const id = editing.value
  if (await act('save', id ? 'Saved' : 'Added. Read it, then switch it on', () => $fetch<unknown>(id ? `/api/admin/hunts/sponsors/${id}` : '/api/admin/hunts/sponsors', { method: id ? 'PUT' : 'POST', body: { ...s } }))) edit(null)
}

const flipping = ref<SponsorForAdmin | null>(null)
const why = ref('')
async function flip() {
  const x = flipping.value!
  if (await act('flip', x.enabled ? 'Switched off' : 'Switched on', () => $fetch(`/api/admin/hunts/sponsors/${x.id}/switch`, { method: 'POST', body: { on: !x.enabled, reason: why.value } }))) {
    flipping.value = null
    why.value = ''
  }
}

const on = reactive({ sponsor: '', of: '', cedis: '', places: ['cards'] as string[] })
const live = computed(() => (data.value?.sponsors ?? []).filter(x => x.enabled).map(x => ({ value: x.id, label: x.name })))
const hunts = computed(() => (data.value?.hunts ?? []).map(h => ({ value: h.hunt ? `h:${h.hunt}` : `t:${h.ticket}`, label: `${h.title}, ${day(h.onDate)}${h.ticket ? ' · by the ticket' : ''}` })))
const cedis = computed(() => on.cedis.trim() === '' ? null : Number(on.cedis))
const toggle = (key: string, v: boolean | 'indeterminate') => { on.places = v ? [...new Set([...on.places, key])] : on.places.filter(p => p !== key) }
async function putOn() {
  const [what, id] = [on.of.slice(0, 1), on.of.slice(2)]
  if (await act('on', 'The sponsor is on the hunt', () => $fetch('/api/admin/hunts/sponsored', { method: 'POST', body: { sponsor: on.sponsor, hunt: what === 'h' ? id : null, ticket: what === 't' ? id : null, places: on.places, fundsPesewas: Math.round((cedis.value ?? 0) * 100) } }))) Object.assign(on, { of: '', cedis: '' })
}

const paying = ref<Sponsored | null>(null)
const p = reactive({ on: '', reference: '', seen: false })
async function paid() {
  const x = paying.value!
  if (await act('paid', 'Written down', () => $fetch(`/api/admin/hunts/sponsored/${x.id}/paid`, { method: 'POST', body: { ...p, amountPesewas: x.fundsPesewas } }))) {
    paying.value = null
    Object.assign(p, { on: '', reference: '', seen: false })
  }
}
const billing = ref<SponsorForAdmin | null>(null)
const b = reactive({ name: '', address: '', tin: '' })
function bill(x: SponsorForAdmin) {
  billing.value = x
  Object.assign(b, { name: x.billing.name ?? '', address: x.billing.address ?? '', tin: x.billing.tin ?? '' })
}
async function saveBilling() {
  if (await act('billing', 'Saved', () => $fetch(`/api/admin/hunts/sponsors/${billing.value!.id}/billing`, { method: 'PUT', body: { ...b } }))) billing.value = null
}
const raising = ref<Sponsored | null>(null)
const po = ref('')
async function raise() {
  const x = raising.value!
  if (await act('raise', 'Invoice raised. Download it and send it to them', () => $fetch(`/api/admin/hunts/sponsored/${x.id}/invoices`, { method: 'POST', body: { amountPesewas: x.fundsPesewas, po: po.value, confirm: true } }))) {
    raising.value = null
  }
}
const voiding = ref<{ id: string, number: string } | null>(null)
const voidWhy = ref('')
async function voidIt() {
  const x = voiding.value!
  if (await act('void', `${x.number} is void`, () => $fetch(`/api/admin/hunts/sponsored/${x.id}/invoices/void`, { method: 'POST', body: { number: x.number, reason: voidWhy.value } }))) {
    voiding.value = null
  }
}
/* Each opens empty: what was typed for one sponsor never lands on another's */
function startRaise(x: Sponsored) {
  po.value = ''
  raising.value = x
}
function startVoid(x: Sponsored) {
  voidWhy.value = ''
  voiding.value = { id: x.id, number: standing(x)!.number }
}
const standing = (x: Sponsored) => x.invoices.find(i => !i.void)
async function copyMonths() {
  try {
    await navigator.clipboard.writeText(sponsorMonthsText(data.value!.months))
    toast.add({ title: 'Copied, ready to paste into a sheet', color: 'success' })
  }
  catch { toast.add({ title: 'Could not copy it: select the table instead', color: 'error' }) }
}
const placeNames = (keys: string[]) => SPONSOR_PLACES.filter(x => keys.includes(x.key)).map(x => x.label.toLowerCase()).join(', ')
async function copyReport(x: Sponsored) {
  try {
    await navigator.clipboard.writeText(reportWords(day(x.onDate), x.report!).join('\n'))
    toast.add({ title: 'Copied', color: 'success' })
  }
  catch { toast.add({ title: 'Could not copy it: select the lines instead', color: 'error' }) }
}
</script>

<template>
  <div class="space-y-6 p-4 sm:p-6">
    <div>
      <UButton label="Hunts" icon="i-lucide-arrow-left" color="neutral" variant="link" class="px-0" :to="back" />
      <h1 class="text-xl font-semibold text-highlighted">Sponsors of hunts</h1>
      <p class="max-w-3xl text-sm text-muted">
        A brand, a mall or a district assembly can pay for a hunt. Its name goes on the places you choose and nowhere else, never on a receipt. Afterwards it gets counts: never a player's name or number.
      </p>
    </div>
    <UAlert v-if="!data?.open" color="neutral" variant="subtle" icon="i-lucide-circle-off" title="Sponsors are off" description="Switch them on in System → Planner, Sponsors of hunts. Until then none can be put on a hunt and no name shows." />

    <div class="grid gap-6 lg:grid-cols-2">
      <UCard>
        <template #header><h2 class="font-semibold">{{ editing ? 'Change a sponsor' : 'Add a sponsor' }}</h2></template>
        <form class="space-y-4" @submit.prevent="save">
          <UFormField label="What it is"><USelect v-model="s.kind" :items="kinds" class="w-full" /></UFormField>
          <UFormField label="Name, as players read it"><UInput v-model="s.name" maxlength="60" class="w-full" /></UFormField>
          <UFormField label="One line under it" hint="Optional" help="No web address, email or phone number."><UInput v-model="s.line" maxlength="80" placeholder="Made in Ghana since 1989" class="w-full" /></UFormField>
          <UFormField label="Logo" hint="Optional" help="One from Files (/media/…) shows everywhere chosen. A link to another site shows on the printed cards alone, so that site never learns who plays."><UInput v-model="s.logoUrl" maxlength="600" placeholder="https://" class="w-full" /></UFormField>
          <p v-if="editing" class="text-sm text-muted">New words or a new logo switch it off until somebody has read them again.</p>
          <div class="flex gap-2">
            <UButton type="submit" :label="editing ? 'Save' : 'Add'" :loading="busy === 'save'" :disabled="s.name.trim().length < 2" />
            <UButton v-if="editing" label="Leave it as it was" color="neutral" variant="ghost" @click="edit(null)" />
          </div>
        </form>
      </UCard>

      <UCard>
        <template #header><h2 class="font-semibold">Who they are</h2></template>
        <p v-if="!data?.sponsors.length" class="text-sm text-muted">None yet.</p>
        <ul v-else class="divide-y divide-default">
          <li v-for="x in data.sponsors" :key="x.id" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div class="flex min-w-0 items-center gap-3">
              <img v-if="x.logoUrl" :src="x.logoUrl" alt="" class="h-10 w-16 shrink-0 rounded bg-white object-contain" referrerpolicy="no-referrer">
              <div class="min-w-0">
                <p class="font-medium text-highlighted">{{ x.name }} <UBadge :label="x.enabled ? 'On' : 'Off'" :color="x.enabled ? 'success' : 'neutral'" variant="subtle" class="ml-1" /></p>
                <p v-if="x.line" class="text-sm text-muted">{{ x.line }}</p>
              </div>
            </div>
            <div class="flex gap-2">
              <UButton label="Change" color="neutral" variant="outline" size="sm" :aria-label="`Change ${x.name}`" @click="edit(x)" />
              <UButton label="Who to bill" color="neutral" variant="outline" size="sm" :aria-label="`Who to bill for ${x.name}`" @click="bill(x)" />
              <UButton :label="x.enabled ? 'Switch off' : 'Switch on'" color="neutral" variant="outline" size="sm" :aria-label="`${x.enabled ? 'Switch off' : 'Switch on'} ${x.name}`" @click="flipping = x" />
            </div>
          </li>
        </ul>
      </UCard>
    </div>

    <UCard v-if="data?.open">
      <template #header><h2 class="font-semibold">Put a sponsor on a hunt</h2></template>
      <p v-if="!live.length || !hunts.length" class="text-sm text-muted">{{ live.length ? 'No hunt is waiting for a sponsor: open one, or put one on sale.' : 'Switch a sponsor on first.' }}</p>
      <div v-else class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-3">
          <UFormField label="Sponsor"><USelect v-model="on.sponsor" :items="live" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="Hunt"><USelect v-model="on.of" :items="hunts" placeholder="Choose" class="w-full" /></UFormField>
          <UFormField label="What it agreed to pay (cedis)" help="0 when it gives something else"><UInput v-model="on.cedis" inputmode="decimal" class="w-full" /></UFormField>
        </div>
        <fieldset class="space-y-2">
          <legend class="text-sm font-medium">Where its name goes</legend>
          <UCheckbox v-for="x in SPONSOR_PLACES" :key="x.key" :model-value="on.places.includes(x.key)" :disabled="!x.ready" :label="x.label" :description="x.ready ? x.help : 'Not ready yet: its screen is still being drawn.'" @update:model-value="v => toggle(x.key, v)" />
        </fieldset>
        <UButton label="Put it on" :loading="busy === 'on'" :disabled="!on.sponsor || !on.of || !on.places.length || cedis == null || !(cedis >= 0)" @click="putOn" />
      </div>
    </UCard>

    <section class="space-y-3" aria-labelledby="sponsored-h">
      <h2 id="sponsored-h" class="font-semibold">Sponsored hunts</h2>
      <p v-if="!data?.sponsored.length" class="text-sm text-muted">None yet.</p>
      <UCard v-for="x in data?.sponsored" :key="x.id">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 space-y-1">
            <p class="font-medium text-highlighted">{{ x.title }}, {{ day(x.onDate) }}</p>
            <p class="text-sm text-muted">{{ x.sponsor }} · on {{ placeNames(x.places) }}</p>
            <p class="text-sm">{{ x.fundsPesewas ? `${staffCedis(x.fundsPesewas)} agreed, ${x.receivedOn ? `arrived ${day(x.receivedOn)}` : 'not arrived yet'}` : 'No money agreed' }}</p>
            <p v-if="x.invoices.length" class="text-sm">Invoice: <template v-for="(i, n) in x.invoices" :key="i.number"><template v-if="n">, </template><a class="underline" :href="`/api/admin/hunts/sponsored/${x.id}/invoices/${i.number}`">{{ i.number }}</a>{{ i.void ? ' (void)' : '' }}</template></p>
            <p v-if="standing(x) && x.off" class="text-sm font-medium">The hunt was called off: void its invoice.</p>
            <p v-else-if="standing(x) && standing(x)!.day !== x.onDate" class="text-sm font-medium">The hunt's day has changed since: void its invoice and raise another.</p>
            <p v-else-if="x.off && x.fundsPesewas && !x.receivedOn" class="text-sm text-muted">The hunt was called off, so there is nothing to bill for.</p>
            <p v-else-if="!x.invoices.length && x.fundsPesewas && !x.billable" class="text-sm text-muted">To raise its invoice, say who to bill, above.</p>
            <ul v-if="x.report" class="text-sm">
              <li v-for="l in reportWords(day(x.onDate), x.report).slice(1)" :key="l">{{ l }}</li>
            </ul>
            <p v-else class="text-sm text-muted">Its counts come a few minutes after the hunt ends.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton v-if="x.report" label="Copy the report" icon="i-lucide-copy" color="neutral" variant="outline" size="sm" @click="copyReport(x)" />
            <UButton v-if="x.fundsPesewas && !x.receivedOn" label="The money arrived" color="neutral" variant="outline" size="sm" @click="paying = x" />
            <UButton v-if="x.fundsPesewas && x.billable && !x.off && !standing(x)" label="Raise its invoice" color="neutral" variant="outline" size="sm" @click="startRaise(x)" />
            <UButton v-if="standing(x)" label="Void the invoice" color="neutral" variant="ghost" size="sm" @click="startVoid(x)" />
            <UButton v-if="!x.report && !x.receivedOn && !x.invoices.length" label="Take it off" color="neutral" variant="ghost" size="sm" :loading="busy === x.id" @click="act(x.id, 'Taken off', () => $fetch(`/api/admin/hunts/sponsored/${x.id}`, { method: 'DELETE' }))" />
          </div>
        </div>
      </UCard>
    </section>

    <section v-if="data?.months.length" class="space-y-3" aria-labelledby="months-h">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 id="months-h" class="font-semibold">Sponsors' money by month</h2>
        <UButton label="Copy for a sheet" icon="i-lucide-copy" color="neutral" variant="outline" size="sm" @click="copyMonths" />
      </div>
      <div class="overflow-x-auto" tabindex="0" role="region" aria-labelledby="months-h">
        <table class="w-full min-w-[40rem] text-sm">
          <thead><tr class="text-left text-muted"><th scope="col" class="py-2 font-medium">Month</th><th v-for="h in ['Agreed', 'Invoiced', 'Arrived', 'Of it, not invoiced', 'Taxes in the rest']" :key="h" scope="col" class="py-2 text-right font-medium">{{ h }}</th></tr></thead>
          <tbody class="divide-y divide-default">
            <tr v-for="m in data.months" :key="m.month"><th scope="row" class="py-2 text-left font-normal">{{ formatDate(new Date(`${m.month}-01T00:00:00Z`), { month: 'long', year: 'numeric', timeZone: 'UTC' }) }}</th><td v-for="(v, n) in [m.agreedPesewas, m.invoicedPesewas, m.arrivedPesewas, m.uninvoicedPesewas, m.taxesPesewas]" :key="n" class="py-2 text-right tabular-nums">{{ staffCedis(v) }}</td></tr>
          </tbody>
        </table>
      </div>
      <p class="text-sm text-muted">Agreed by the hunt's day, invoiced by the day it was raised, arrived by the day it reached the account. What came with no invoice has no taxes worked out: raise one. Reports, which is each host's, doesn't have it; rule R4, how close sales are to VAT, does.</p>
    </section>

    <UModal :open="!!billing" title="Who to bill" description="As it is registered, for the invoice. Players never see it. An invoice keeps the details it was raised with." @update:open="v => { if (!v) billing = null }">
      <template #body>
        <div class="space-y-4">
          <UFormField label="Registered name"><UInput v-model="b.name" maxlength="120" class="w-full" /></UFormField>
          <UFormField label="Address" hint="Optional"><UTextarea v-model="b.address" :maxlength="300" class="w-full" /></UFormField>
          <UFormField label="TIN" hint="Optional"><UInput v-model="b.tin" maxlength="40" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <UButton label="Save" :loading="busy === 'billing'" :disabled="b.name.trim().length < 2" @click="saveBilling" />
        <UButton label="Not now" color="neutral" variant="ghost" @click="billing = null" />
      </template>
    </UModal>
    <UModal :open="!!raising" title="Raise its invoice?" :description="raising ? `${staffCedis(raising.fundsPesewas)} to ${raising.sponsor}, for the hunt on ${day(raising.onDate)}, taxes included. It gets the next SPN number and isn't sent: download it and send it yourself.` : ''" @update:open="v => { if (!v) raising = null }">
      <template #body><UFormField label="Their purchase-order number" hint="Optional"><UInput v-model="po" maxlength="40" class="w-full" /></UFormField></template>
      <template #footer>
        <UButton label="Raise it" :loading="busy === 'raise'" @click="raise" />
        <UButton label="Not now" color="neutral" variant="ghost" @click="raising = null" />
      </template>
    </UModal>
    <UModal :open="!!voiding" :title="`Void ${voiding?.number ?? ''}?`" description="It is kept, marked void, and its number isn't used again. You can then raise another." @update:open="v => { if (!v) voiding = null }">
      <template #body><UFormField label="Why"><UInput v-model="voidWhy" maxlength="300" class="w-full" /></UFormField></template>
      <template #footer>
        <UButton label="Void it" color="error" :loading="busy === 'void'" :disabled="voidWhy.trim().length < 3" @click="voidIt" />
        <UButton label="Keep it" color="neutral" variant="ghost" @click="voiding = null" />
      </template>
    </UModal>
    <UModal :open="!!flipping" :title="`Switch ${flipping?.name ?? ''} ${flipping?.enabled ? 'off' : 'on'}?`" :description="flipping?.enabled ? 'Its name goes from every hunt at once.' : 'You have read its words and seen its logo, and players may see them.'" @update:open="v => { if (!v) flipping = null }">
      <template #body><UFormField label="Why"><UInput v-model="why" maxlength="300" class="w-full" /></UFormField></template>
      <template #footer>
        <UButton :label="flipping?.enabled ? 'Switch off' : 'Switch on'" :loading="busy === 'flip'" :disabled="why.trim().length < 3" @click="flip" />
        <UButton label="Not now" color="neutral" variant="ghost" @click="flipping = null" />
      </template>
    </UModal>
    <UModal :open="!!paying" title="The money arrived" :description="paying ? `${staffCedis(paying.fundsPesewas)} from ${paying.sponsor}. This only writes it down: it moves no money.` : ''" @update:open="v => { if (!v) paying = null }">
      <template #body>
        <div class="space-y-4">
          <UFormField label="The day it reached the account"><UInput v-model="p.on" type="date" class="w-full" /></UFormField>
          <UFormField label="The bank's reference"><UInput v-model="p.reference" maxlength="60" class="w-full" /></UFormField>
          <UCheckbox v-model="p.seen" label="I have seen it in the account" />
        </div>
      </template>
      <template #footer>
        <UButton label="Write it down" :loading="busy === 'paid'" :disabled="!p.on || p.reference.trim().length < 3 || !p.seen" @click="paid" />
        <UButton label="Not now" color="neutral" variant="ghost" @click="paying = null" />
      </template>
    </UModal>
  </div>
</template>
