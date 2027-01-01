<script setup lang="ts">
/**
 * System → Scouts' pay (#1107, D503): what each scout earned and what for,
 * a fee taken back, and the payout list that pays them. Sys-admins only (the
 * server's System guard and each route check). docs/manual/91-scouts-pay.md
 */
import { fetchProblem, staffCedis } from '../../../../../../booking/shared/utils/staff'
import { CLAW_BACK_WHY, type ClawBackWhy } from '../../../../../shared/utils/scoutPay'
import type { ScoutPayOffice } from '../../../../../server/utils/scoutPayRead'

useHead({ title: 'Scouts\' pay' })
const toast = useToast()
const { data, error, refresh } = await useFetch<ScoutPayOffice>('/api/admin/scout-pay', { key: 'admin-scout-pay' })
type Person = ScoutPayOffice['people'][number]
type Line = Person['lines'][number]
const day = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const at = (l: Line) => l.paidOn ? `Paid ${day(l.paidOn)}` : l.payout ? `On ${l.payout}` : l.kind === 'claw_back' ? 'Comes off the next payout' : 'Joins Monday\'s list'
/** Drawn again when a fee is taken back: the list below shows the payout without it */
const list = ref(0)
const busy = ref(false)
async function send(work: () => Promise<unknown>, done: string) {
  busy.value = true
  try {
    await work()
    toast.add({ title: done, color: 'success' })
    list.value++
    await refresh()
    return true
  }
  catch (e) {
    toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' })
    return false
  }
  finally {
    busy.value = false
  }
}

const taking = ref<{ person: Person, line: Line } | null>(null)
const why = ref<ClawBackWhy>()
const note = ref('')
function startTake(person: Person, line: Line) {
  why.value = undefined
  note.value = ''
  taking.value = { person, line }
}
async function take() {
  const { line } = taking.value!
  if (await send(() => $fetch(`/api/admin/scout-pay/lines/${line.id}/take-back`, { method: 'POST', body: { why: why.value, expectPesewas: line.amountPesewas, note: note.value.trim() || null, confirm: true } }), 'Fee taken back')) taking.value = null
}
const undoing = ref<{ person: Person, line: Line } | null>(null)
const reason = ref('')
function startUndo(person: Person, line: Line) {
  reason.value = ''
  undoing.value = { person, line }
}
async function undo() {
  if (await send(() => $fetch(`/api/admin/scout-pay/lines/${undoing.value!.line.id}/undo`, { method: 'POST', body: { reason: reason.value.trim(), confirm: true } }), 'Undone: the fee stands')) undoing.value = null
}
const whyItems = Object.entries(CLAW_BACK_WHY).map(([value, label]) => ({ value: value as ClawBackWhy, label }))

const paying = ref<Person | null>(null)
const recipient = ref('')
const recipientOk = computed(() => /^RCP_[a-z0-9]{6,40}$/i.test(recipient.value.trim()))
function startAccount(p: Person) {
  recipient.value = ''
  paying.value = p
}
async function saveAccount() {
  if (await send(() => $fetch(`/api/admin/scout-pay/people/${paying.value!.id}`, { method: 'PUT', body: { recipient: recipient.value.trim() } }), 'Payout account saved')) paying.value = null
}
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Scouts' pay</h1>
      <p class="max-w-3xl text-sm text-muted">What each scout earned, worked out every night from what they did. The list takes it every Monday, and only a sys-admin pays it.</p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />

    <template v-else-if="data">
      <UAlert v-if="!data.on" color="neutral" variant="subtle" icon="i-lucide-hand-coins" title="Scouts' pay is switched off" description="Nothing new earns anything here: pay scouts by hand for that until you switch it on below. Anything earned while it was on is still on this page and still joins the list, so don't pay that by hand too." />

      <UCard v-if="!data.people.length"><p class="text-sm text-muted">Nobody has earned anything yet. A line comes here the night after a scout earns it.</p></UCard>
      <UCard v-for="p in data.people" :key="p.id">
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <h2 class="break-words font-semibold text-highlighted">{{ p.name }}</h2>
              <p class="text-sm text-muted">{{ [`${staffCedis(p.onListPesewas)} on the list`, `${staffCedis(p.waitingPesewas)} not on it yet`, `${staffCedis(p.paidPesewas)} paid`].join(' · ') }}</p>
              <p v-if="p.takenBack" class="mt-1 text-sm text-warning">{{ p.takenBack === 1 ? 'One fee taken back.' : `${p.takenBack} fees taken back.` }}</p>
            </div>
            <UButton :label="p.hasAccount ? 'Change where they are paid' : 'Add where they are paid'" :aria-label="`${p.hasAccount ? 'Change' : 'Add'} where they are paid: ${p.name}`" size="sm" color="neutral" variant="outline" @click="startAccount(p)" />
          </div>
        </template>
        <ul class="divide-y divide-default" :aria-label="`What ${p.name} earned`">
          <li v-for="l in p.lines" :key="l.id" class="grid gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_10rem_7rem_6rem] sm:items-center">
            <span class="min-w-0"><span class="block break-words text-highlighted" :class="{ 'line-through': l.takenBack }">{{ l.words }}</span><span class="block text-sm text-muted">{{ day(l.onDate) }}<template v-if="l.bookingCode"> · {{ l.bookingCode }}</template></span></span>
            <span class="text-sm text-muted">{{ at(l) }}</span>
            <span class="tabular-nums sm:text-right" :class="l.amountPesewas < 0 ? 'text-error' : 'text-highlighted'">{{ l.amountPesewas < 0 ? `−${staffCedis(-l.amountPesewas)}` : staffCedis(l.amountPesewas) }}</span>
            <span class="sm:text-right"><UButton v-if="l.until" label="Take back" :aria-label="`Take back: ${l.words}`" size="sm" color="error" variant="outline" @click="startTake(p, l)" /><UButton v-else-if="l.undo" label="Undo" :aria-label="`Undo: ${l.words}`" size="sm" color="neutral" variant="outline" @click="startUndo(p, l)" /></span>
          </li>
        </ul>
        <p v-if="p.more" class="mt-3 text-sm text-muted">Older lines are on their monthly statements, below.</p>
      </UCard>

      <section aria-label="The payout list" class="space-y-3">
        <h2 class="font-semibold text-highlighted">The payout list</h2>
        <PayoutsBoard :key="list" :slug="data.slug" scouts @changed="refresh" />
      </section>

      <AdminRuleSettings group="scout-pay" @saved="refresh" />
    </template>

    <UModal :open="!!taking" title="Take this fee back?" :description="taking ? `${taking.person.name}: ${taking.line.words}, ${staffCedis(taking.line.amountPesewas)}` : ''" @update:open="v => { if (!v) taking = null }">
      <template #body>
        <div class="space-y-4">
          <p class="text-sm">It comes off their next payout. You can undo it until that payout is sent or paid.</p>
          <UFormField label="Why" name="why"><URadioGroup v-model="why" :items="whyItems" /></UFormField>
          <UFormField label="Note" name="note" help="Kept in the activity log, for sys-admins only."><UInput v-model="note" autocomplete="off" maxlength="300" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="taking = null" />
          <UButton label="Take it back" color="error" :disabled="!why" :loading="busy" @click="take" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!undoing" title="Undo this?" :description="undoing ? `${undoing.person.name}: ${undoing.line.words}, ${staffCedis(-undoing.line.amountPesewas)}` : ''" @update:open="v => { if (!v) undoing = null }">
      <template #body>
        <div class="space-y-4">
          <p class="text-sm">The fee stands again. If it wasn't paid yet, the scout is owed it. You can still take it back within its days.</p>
          <UFormField label="Why" name="reason" help="Kept in the activity log, for sys-admins only."><UInput v-model="reason" autocomplete="off" maxlength="300" class="w-full" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="undoing = null" />
          <UButton label="Undo it" :disabled="reason.trim().length < 3" :loading="busy" @click="undo" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!paying" :title="`Where ${paying?.name ?? ''} is paid`" description="Paystack's code for their mobile money." @update:open="v => { if (!v) paying = null }">
      <template #body>
        <UFormField label="Payout recipient" name="recipient" help="In Paystack, add them under Transfers → Recipients, then copy the code. Never a phone number." :error="recipient && !recipientOk ? 'It starts with RCP_' : undefined">
          <UInput v-model="recipient" placeholder="RCP_" autocomplete="off" class="w-full" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="paying = null" />
          <UButton label="Save" :disabled="!recipientOk" :loading="busy" @click="saveAccount" />
        </div>
      </template>
    </UModal>
  </div>
</template>
