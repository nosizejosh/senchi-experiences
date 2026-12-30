<script setup lang="ts">
/**
 * One incident (#1113, D476, D477): the emergency numbers first when somebody
 * is hurt, then the runbook's steps, each with what it opens, what the guest
 * can have with the engine's own amounts, and everything done about it. It
 * refreshes by itself. docs/manual/82-trip-days.md
 */
import { formatCedis } from '../../../../../../../catalogue/shared/utils/money'
import { useLastGood } from '../../../../../composables/useLastGood'
import { fetchProblem } from '../../../../../../../booking/shared/utils/staff'
import { FAULT_WORDS, INCIDENT_FAULTS, TROUBLE_WORDS, MESSAGE_MAX, type IncidentFault, type StepOpens } from '../../../../../../shared/utils/runbooks'
import { logWords, responseWords, type IncidentView, type RemedyView } from '../../../../../../shared/utils/incidentView'
import { boardDay } from '../../../../../../shared/utils/tripBoard'

const route = useRoute()
const toast = useToast()
const base = `/api/trip-days/incidents/${route.params.id}`
const reload = ref<() => Promise<void>>()
useIntervalFn(() => { if (document.visibilityState === 'visible') void reload.value?.() }, 30_000)
const now = useNow({ interval: 15_000 })
const { data, error, refresh } = await useFetch<IncidentView>(base)
reload.value = async () => { await refresh() }
const { shown: i, stale } = useLastGood<IncidentView>(data, error)
const answer = computed(() => i.value ? responseWords(i.value, i.value.withinMinutes, now.value) : null)
const cedis = (n: number) => formatCedis(n) ?? 'GH₵0'

const busy = ref('')
async function act(name: string, path: string, body: object, done?: string): Promise<unknown> {
  busy.value = name
  let r: unknown = null
  try {
    r = await $fetch(`${base}/${path}`, { method: 'POST', body }) ?? true
    if (done) toast.add({ title: done, color: 'success' })
  }
  catch (e) { toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' }) }
  await refresh()
  busy.value = ''
  return r
}
const take = () => act('take', 'take', {})
const tick = (step: string, done: boolean) => act(`step-${step}`, 'steps', { step, done })

/** Which step's extra is open: one at a time, so a phone shows the step and what it needs */
const opened = ref<string | null>(null)
const show = (id: string) => { opened.value = opened.value === id ? null : id }

const contact = ref<{ name: string, phone: string | null, email: string | null } | null>(null)
async function ring() {
  busy.value = 'ring'
  try { contact.value = await $fetch(`/api/trip-days/bookings/${i.value!.code}/contact`) }
  catch (e) { toast.add({ title: 'Not opened', description: fetchProblem(e).message, color: 'error' }) }
  busy.value = ''
}
interface StandIn { productId: string, name: string, partner: string, phone: string | null, time: string | null, pricePesewas: number | null }
const others = ref<StandIn[] | null>(null)
async function lookForOthers() {
  busy.value = 'others'
  try { others.value = (await $fetch<{ standIns: StandIn[] }>(`/api/trip-days/stops/${i.value!.lineId}/stand-ins`)).standIns }
  catch (e) { toast.add({ title: 'Not found', description: fetchProblem(e).message, color: 'error' }) }
  busy.value = ''
}
function openStep(id: string, what: StepOpens) {
  show(id)
  if (opened.value === id && what === 'stand_ins' && !others.value) void lookForOthers()
}

const words = ref(i.value?.message ?? '')
/** The press: sent again after a lost answer, it is the same message. Other words are another one */
let messageKey = crypto.randomUUID()
watch(words, () => { messageKey = crypto.randomUUID() })
async function send() {
  const r = await act('message', 'message', { words: words.value, key: messageKey }) as { went: boolean, says: string } | null
  if (!r) return
  toast.add({ title: r.says, color: r.went ? 'success' : 'error' })
  if (r.went) {
    words.value = ''
  }
}

const asking = ref<RemedyView | null>(null)
const ask = ref({ cedis: 0, why: '' })
let askKey = ''
watch(() => [ask.value.cedis, ask.value.why], () => { askKey = crypto.randomUUID() }, { flush: 'sync' })
function startAsk(r: RemedyView) {
  asking.value = r
  ask.value = { cedis: (r.amountPesewas ?? 0) / 100, why: '' }
  askKey = crypto.randomUUID()
}
async function sendAsk() {
  const r = await act('refund', 'refund', { amountPesewas: Math.round(ask.value.cedis * 100), why: ask.value.why, key: askKey }, 'Asked for. Somebody else approves it in System → Approvals.')
  if (r) asking.value = null
}

/** When we were told, on today's clock: a time later than now was yesterday's */
const told = ref('')
const telling = ref(false)
async function saveTold() {
  let at = Date.parse(`${new Date().toISOString().slice(0, 10)}T${told.value}:00.000Z`)
  if (at > Date.now()) at -= 86_400_000
  if (await act('told', 'told', { toldAt: new Date(at).toISOString() }, 'Kept')) telling.value = false
}

const note = ref('')
async function saveNote() { if (await act('note', 'note', { note: note.value }, 'Kept')) note.value = '' }
const closing = ref(false)
const end = ref<{ fault: IncidentFault | undefined, outcome: string }>({ fault: undefined, outcome: '' })
const faults = computed(() => INCIDENT_FAULTS.filter(f => f !== 'partner' || !i.value?.own).map(f => ({ value: f, label: FAULT_WORDS[f] })))
async function close() { if (await act('close', 'close', end.value, 'Closed')) closing.value = false }
</script>

<template>
  <UDashboardPanel id="trip-incident">
    <template #header>
      <UDashboardNavbar :title="i ? TROUBLE_WORDS[i.kind].label : 'What went wrong'">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton icon="i-lucide-arrow-left" label="Trip days" color="neutral" variant="ghost" :to="`/admin/${route.params.tenant_slug}/trip-days`" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex w-full max-w-2xl flex-col gap-5">
        <UAlert v-if="error && !i" color="error" variant="subtle" title="Could not load it" :description="error.statusMessage || error.message" />
        <template v-else-if="i && answer">
          <UAlert v-if="stale" color="warning" variant="subtle" icon="i-lucide-wifi-off" :title="stale" />
          <EmergencyPanel v-if="i.kind === 'medical'" :numbers="i.emergency.numbers" :near="i.emergency.near" :today="i.today" :number-days="i.numberDays" :hospital-km="i.hospitalKm" />
          <header class="flex flex-col gap-1">
            <h2 class="text-xl font-bold text-highlighted">{{ i.stop }}</h2>
            <p class="text-sm text-muted">{{ i.code }} · {{ boardDay(i.onDate) }}{{ i.time ? `, ${i.time}` : '' }} · {{ i.partner }}</p>
            <p v-if="i.surprise" class="text-sm font-bold text-error">A surprise: speak only to whoever booked.</p>
            <p class="font-medium" :class="!i.answeredAt ? 'text-error' : answer.late ? 'text-warning' : 'text-muted'">{{ answer.words }}</p>
            <form v-if="telling && !i.closedAt" class="flex flex-wrap items-end gap-2 pt-1" @submit.prevent="saveTold">
              <UFormField label="We were told at"><UInput v-model="told" type="time" required /></UFormField>
              <UButton type="submit" label="Save" color="neutral" variant="outline" :loading="busy === 'told'" :disabled="!told" />
            </form>
            <UButton v-else-if="!i.closedAt" class="w-fit p-0" variant="link" color="neutral" label="We were told earlier" @click="telling = true" />
            <p v-if="i.partnerBefore" class="text-sm text-muted">{{ i.partnerBefore }} more with {{ i.partner }} in the last {{ i.logDays }} days.</p>
          </header>
          <UButton v-if="!i.answeredAt && !i.closedAt" size="xl" block icon="i-lucide-hand" label="I've got it" :loading="busy === 'take'" @click="take" />
          <UAlert v-if="i.closedAt" color="neutral" variant="subtle" :title="`Closed. ${i.fault ? `Whose doing: ${FAULT_WORDS[i.fault]}.` : ''}`" :description="i.outcome ?? undefined" :actions="[{ label: 'Open it again', color: 'neutral', variant: 'outline', onClick: () => { void act('reopen', 'reopen', {}) } }]" />

          <ol v-else class="flex flex-col gap-2" aria-label="Steps">
            <li v-for="(s, n) in i.steps" :key="s.id" class="rounded-xl border p-4" :class="s.done ? 'border-default bg-elevated/40' : 'border-default'">
              <div class="flex items-start gap-3">
                <UCheckbox :model-value="!!s.done" size="xl" :disabled="busy === `step-${s.id}`" :aria-label="`Step ${n + 1} done`" class="pt-0.5" @update:model-value="v => tick(s.id, !!v)" />
                <div class="min-w-0 grow">
                  <p :class="s.done ? 'text-muted' : 'text-highlighted'">{{ s.text }}</p>
                  <p v-if="s.done" class="text-xs text-muted">{{ s.done.by }}, {{ s.done.at.slice(11, 16) }}</p>
                  <div v-if="s.opens" class="pt-2">
                    <template v-if="s.opens === 'guest'">
                      <UButton v-if="!contact" size="sm" color="neutral" variant="outline" icon="i-lucide-phone" :label="i.lead ? `Ring ${i.lead}` : 'Ring the guest'" :loading="busy === 'ring'" @click="ring" />
                      <UButton v-else-if="contact.phone" size="lg" icon="i-lucide-phone" :to="`tel:${contact.phone}`" external :label="`${contact.name}: ${contact.phone}`" />
                      <UButton v-else-if="contact.email" color="neutral" variant="outline" icon="i-lucide-mail" :to="`mailto:${contact.email}`" external :label="contact.email" />
                    </template>
                    <template v-else-if="s.opens === 'partner'">
                      <UButton v-if="i.partnerPhone" size="sm" color="neutral" variant="outline" icon="i-lucide-phone" :to="`tel:${i.partnerPhone}`" external :label="`${i.partner}: ${i.partnerPhone}`" />
                      <p v-else class="text-sm text-muted">{{ i.own ? `${i.host} runs this stop itself.` : `No number for ${i.partner} here.` }}</p>
                    </template>
                    <UButton v-else size="sm" color="neutral" variant="outline" :icon="opened === s.id ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :label="s.opens === 'stand_ins' ? 'Who could stand in' : s.opens === 'remedy' ? 'What they can have' : 'The message'" :aria-expanded="opened === s.id" @click="openStep(s.id, s.opens)" />
                  </div>
                  <div v-if="opened === s.id && s.opens === 'stand_ins'" class="pt-3 text-sm">
                    <p v-if="!others" class="text-muted">Looking…</p>
                    <p v-else-if="!others.length" class="text-muted">Nobody we've tried in person has room for this group that day.</p>
                    <ul v-else class="space-y-2">
                      <li v-for="o in others" :key="o.productId"><b>{{ o.time ? `${o.time} · ` : '' }}{{ o.name }}</b><span class="block text-muted">{{ o.partner }}<template v-if="o.phone"> · <ULink :to="`tel:${o.phone}`" class="font-medium text-primary">{{ o.phone }}</ULink></template><template v-if="o.pricePesewas"> · {{ cedis(o.pricePesewas) }}</template></span></li>
                    </ul>
                    <p v-if="others?.length" class="pt-2 text-muted">They have room now; nothing is held. Ring first.</p>
                  </div>
                  <ul v-if="opened === s.id && s.opens === 'remedy'" class="flex flex-col gap-3 pt-3">
                    <li v-for="r in i.remedies" :key="r.key" class="rounded-lg border border-default p-3">
                      <b class="block">{{ r.title }}</b>
                      <p class="text-sm text-muted">{{ r.says }}</p>
                      <UButton v-if="r.onBooking && i.staff" size="sm" class="mt-2" color="neutral" variant="outline" trailing-icon="i-lucide-arrow-right" label="Open the booking" :to="`/admin/${i.hostSlug}/bookings/${i.code}`" />
                      <p v-else-if="r.onBooking" class="pt-1 text-sm">A sys-admin or {{ i.host }}'s owner does this.</p>
                      <UButton v-if="r.askUpTo" size="sm" class="mt-2" color="neutral" variant="outline" icon="i-lucide-hand-coins" label="Ask for it" @click="startAsk(r)" />
                    </li>
                    <li v-if="!i.remedies.length" class="text-sm text-muted">Nothing has been paid yet, so there is nothing to give back.</li>
                  </ul>
                  <form v-if="opened === s.id && s.opens === 'message'" class="flex flex-col gap-2 pt-3" @submit.prevent="send">
                    <UFormField label="To the guest" help="Read it first. The booking's code and the link to their page are added.">
                      <UTextarea v-model="words" class="w-full" :rows="4" :maxlength="MESSAGE_MAX" />
                    </UFormField>
                    <UButton type="submit" class="w-fit" icon="i-lucide-send" label="Send to the guest" :loading="busy === 'message'" :disabled="words.trim().length < 3" />
                  </form>
                </div>
              </div>
            </li>
          </ol>

          <section v-if="!i.closedAt" class="flex flex-col gap-2">
            <UFormField label="Add a note" help="What happened and what was agreed. Nothing about anyone's health.">
              <UTextarea v-model="note" class="w-full" :rows="2" maxlength="1000" />
            </UFormField>
            <div class="flex flex-wrap gap-2">
              <UButton color="neutral" variant="outline" label="Keep the note" :loading="busy === 'note'" :disabled="note.trim().length < 3" @click="saveNote" />
              <UButton icon="i-lucide-check" label="Close it" @click="closing = true" />
            </div>
          </section>

          <section class="flex flex-col gap-2">
            <h3 class="font-semibold">What was done</h3>
            <ol class="flex flex-col gap-2 text-sm">
              <li v-for="l in i.log" :key="l.id"><span class="text-muted">{{ logWords(l, cedis) }}</span><span v-if="l.words" class="block break-words">{{ l.words }}</span></li>
            </ol>
          </section>
        </template>
      </div>

      <UModal :open="!!asking" title="Ask for money back" description="It moves nothing. Somebody else approves it in System → Approvals." @update:open="v => { if (!v) asking = null }">
        <template #body>
          <form id="ask-refund" class="space-y-3" @submit.prevent="sendAsk">
            <UFormField label="Amount in cedis" :help="asking?.askUpTo ? `Up to ${cedis(asking.askUpTo)}` : undefined" required>
              <UInput v-model.number="ask.cedis" type="number" min="1" step="0.01" :max="(asking?.askUpTo ?? 0) / 100" class="w-full" />
            </UFormField>
            <UFormField label="Why" required><UTextarea v-model="ask.why" class="w-full" :rows="2" maxlength="300" /></UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="asking = null" />
            <UButton type="submit" form="ask-refund" label="Ask" :loading="busy === 'refund'" :disabled="!(ask.cedis >= 1) || ask.why.trim().length < 3" />
          </div>
        </template>
      </UModal>
      <UModal v-model:open="closing" title="Close it" description="What it came to, so the same thing doesn't happen twice.">
        <template #body>
          <form id="close-incident" class="space-y-3" @submit.prevent="close">
            <UFormField label="Whose doing was it?" required><USelect v-model="end.fault" :items="faults" class="w-full" placeholder="Choose" /></UFormField>
            <UFormField label="What it came to" help="Nothing about anyone's health." required><UTextarea v-model="end.outcome" class="w-full" :rows="3" maxlength="500" /></UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="closing = false" />
            <UButton type="submit" form="close-incident" label="Close it" :loading="busy === 'close'" :disabled="!end.fault || end.outcome.trim().length < 3" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
