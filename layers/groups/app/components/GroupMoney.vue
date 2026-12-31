<script setup lang="ts">
/**
 * The group's booking on its shared plan (#101, D177, D178): who has paid
 * their share, the deadline, and my own share with Pay. Organisers choose
 * how the group pays: one payment (the booking page) or a split, equal, by
 * what each joins, or amounts they type, between the members on the list.
 * They can cover a share nobody paid, or take someone out of the split.
 * Where the occasion pays a split by deposit (#548, D192), each pays their
 * deposit part by the deadline and the rest of their share by the balance
 * date. Every amount here is the server's; the page never sets one, and only the
 * server marks anything paid. Loaded only for members of a plan that's booked.
 */
import { groupError, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [] }>()
const api = useGroupApi(props.code)
const b = computed(() => props.view.booking!)
const organiser = computed(() => !!props.view.me?.organiser)
const busy = ref(false)
const error = ref<string | null>(null)

const STATUS: Record<string, string> = {
  awaiting_payment: 'Waiting for payment',
  awaiting_partner: 'Paid · waiting for a partner\'s yes',
  confirmed: 'Confirmed',
  balance_due: 'Confirmed · balance due',
  paid: 'Paid in full',
  completed: 'Done',
  requested: 'Asked for a price',
  quoted: 'Priced · waiting for payment',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
  expired: 'The time to pay ran out'
}
const when = (iso: string) => formatDate(new Date(iso), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })
const mine = computed(() => b.value.payers.find(p => p.me) ?? null)
/** "3 hours", "1 hour": System → Reminders' timings, sent with the page (#660) */
const hours = (n: number) => n === 1 ? 'hour' : `${n} hours`
/** Shares or a choice still open before a deadline: a held booking, or a quote (#534, D221) */
const waiting = computed(() => (b.value.status === 'awaiting_payment' || b.value.status === 'quoted') && !!b.value.deadline && Date.parse(b.value.deadline) > Date.now())
const quote = computed(() => b.value.status === 'quoted' && !b.value.split && !!b.value.quoteValidUntil && b.value.quoteValidUntil >= new Date().toISOString().slice(0, 10))
/** Shares still being collected: before the deadline, or after a deposit until the rest is in (#548, D192) */
const collecting = computed(() => waiting.value || (b.value.pays === 'deposit' && ['confirmed', 'balance_due'].includes(b.value.status)))
const deposit = computed(() => b.value.phase === 'deposit')
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
/** "GH₵8.68 in taxes and levies", or "taxes and levies" when some aren't itemised for guests (#568) */
const total = computed(() => taxesIncluded(b.value.taxes))
const words = (i: { pesewas: number | null }) => i.pesewas != null ? `${formatCedis(i.pesewas)} in taxes and levies` : 'taxes and levies'
const canChoose = computed(() => organiser.value && (waiting.value || quote.value) && !b.value.split && !b.value.started)

/* Choosing how to pay */
const choosing = ref(false)
const method = ref<'equal' | 'choices' | 'custom' | 'allowance'>(props.view.budget ? 'allowance' : 'equal')
// A budget set or taken off while the card is open: offer it first, or stop asking for it
watch(() => !!props.view.budget, (has) => { method.value = has ? 'allowance' : method.value === 'allowance' ? 'equal' : method.value })
const candidates = computed(() => props.view.roster.filter(r => r.memberId && r.memberId !== b.value.bookedBy))
const bookerName = computed(() => b.value.bookedBy === props.view.me?.id ? 'You' : (props.view.members.find(m => m.id === b.value.bookedBy)?.firstName ?? 'The organiser'))
const picked = ref<string[]>([])
watch(choosing, (on) => { if (on && !picked.value.length) picked.value = candidates.value.map(r => r.memberId!) })
const amounts = ref<Record<string, string>>({})
const toPesewas = (s: string | undefined) => Math.round(Number(String(s ?? '').replace(/[^\d.]/g, '')) * 100)
const request = () => ({
  method: method.value,
  // A team budget's payers are everyone over the allowance, worked out on the server (#103)
  members: method.value === 'allowance' ? [] : picked.value,
  ...(method.value === 'custom' ? { amounts: ['booker', ...picked.value].map(id => toPesewas(amounts.value[id])) } : {})
})
const preview = ref<{ deadline: string, teamBudget: { company: string, allowancePesewas: number, people: number } | null, shares: Array<{ number: number, firstName: string | null, sharePesewas: number }> } | null>(null)
async function run<T>(fn: () => Promise<T>): Promise<T | null> {
  busy.value = true
  error.value = null
  try {
    return await fn()
  }
  catch (e) {
    error.value = groupError(e)
    return null
  }
  finally {
    busy.value = false
  }
}
async function look() {
  preview.value = await run(() => api.split({ do: 'preview', ...request() }) as Promise<NonNullable<typeof preview.value>>)
}
async function confirm() {
  if (await run(() => api.split({ do: 'start', ...request(), expect: preview.value?.shares.map(x => x.sharePesewas) }))) {
    choosing.value = false
    preview.value = null
    emit('changed')
  }
}
watch([method, picked, amounts], () => { preview.value = null }, { deep: true })
const nameOfMember = (id: string) => props.view.roster.find(r => r.memberId === id)?.firstName ?? 'Guest'

async function change(kind: 'cover' | 'drop', number: number) {
  if (await run(() => api.split({ do: kind, payer: number }))) emit('changed')
}
const confirmOut = ref<number | null>(null)

/* The tracker (#102, D217, D218) */
const STATE: Record<string, string> = { paid: 'Paid', deposit_paid: 'Deposit paid', part: 'Paid part', owes: 'Not paid yet', covered: 'Covered by the organiser', dropped: 'Dropped out' }
const note = ref('')
const owing = computed(() => b.value.payers.filter(p => p.status === 'due' && !p.me && (p.nowPesewas ?? 0) > 0))
async function remind(payer: number | 'all', name?: string) {
  note.value = ''
  const r = await run(() => api.split({ do: 'remind', payer }) as Promise<{ sent: number, skipped: number, unreachable: string[], refused: string[] }>)
  if (!r) {
    // Said where "Reminder sent" is: the card's own line for errors is below the fold on a phone (#928)
    note.value = error.value ?? ''
    error.value = null
    return
  }
  note.value = payer === 'all'
    ? (r.sent ? `Reminder sent to ${r.sent} ${r.sent === 1 ? 'person' : 'people'}.` : 'Nobody was reminded.') + (r.skipped ? ` ${r.skipped} had one in the last ${hours(b.value.reminders.nudgeHours)}.` : '') + (r.unreachable.length ? ` I can't reach ${r.unreachable.join(' and ')}: tell them yourself.` : '') + (r.refused.length ? ` The reminder to ${r.refused.join(' and ')} didn't go just now: try again in a minute.` : '')
    : `Reminder sent to ${name}.`
  emit('changed')
}
async function showAmounts(show: boolean) {
  if (await run(() => api.split({ do: 'amounts', show }))) emit('changed')
}

async function pay(change?: string) {
  const r = await run(() => api.pay(change))
  if (r) window.location.assign(r.authorizationUrl)
}
</script>

<template>
  <section class="money mt-4" aria-labelledby="g-money-h">
    <p class="g-label">Booked · {{ b.code }}</p>
    <h2 id="g-money-h" class="text-lg font-extrabold">{{ STATUS[b.status] ?? b.status }}</h2>
    <p v-if="b.totalPesewas != null" class="text-sm"><template v-if="b.paidPesewas != null">{{ formatCedis(b.paidPesewas) || 'GH₵0' }} of {{ formatCedis(b.totalPesewas) }} paid</template><template v-else>{{ b.paidCount.paid }} of {{ b.paidCount.of }} have paid{{ deposit ? ' their deposit' : '' }}</template><template v-if="b.split && waiting && b.deadline"> · {{ deposit ? 'each deposit' : 'every share' }} by {{ when(b.deadline) }}</template></p>
    <!-- What the total includes (#568, D215): the taxes guests may see -->
    <p v-if="b.totalPesewas != null && total" class="text-[0.8125rem] text-ds-ink-muted">The total includes {{ words(total) }}.</p>
    <p v-if="b.split && b.pays === 'deposit' && b.balanceDueDate && collecting" class="text-sm">{{ deposit ? `Deposit now (${formatCedis(b.depositPesewas)} in all), the rest of each share by ${day(b.balanceDueDate)}.` : `Confirmed. The rest of each share by ${day(b.balanceDueDate)}.` }}</p>

    <!-- A dearer weather change each payer pays a part of (#642, D288) -->
    <p v-for="c in b.changes.filter(x => x.applied)" :key="c.id" class="mt-2 text-sm"><b>Changed for the weather:</b> {{ c.words }}.</p>
    <div v-for="c in b.changes.filter(x => !x.applied)" :key="c.id" class="mt-3 rounded-ds-m border-2 border-[var(--ds-warning)] p-3" role="region" :aria-label="`Weather change: ${c.words}`">
      <p class="g-label">Weather change · held until {{ when(c.holdUntil!) }}</p>
      <p class="mt-1 font-bold">{{ c.words }}</p>
      <ul class="mt-2 space-y-1 text-sm">
        <li v-for="p in c.parts" :key="p.number" class="flex items-center gap-3">
          <span class="flex-1">{{ p.firstName }}<template v-if="p.me"> (you)</template></span>
          <span v-if="p.payPesewas != null" class="font-bold">{{ formatCedis(p.payPesewas) }}</span>
          <span :class="p.paid ? 'tag paid' : 'tag'">{{ p.paid ? 'Paid' : 'To pay' }}</span>
        </li>
      </ul>
      <button v-if="c.minePesewas" type="button" class="g-btn mt-3 w-full" :disabled="busy" @click="pay(c.id)">Pay my part · {{ formatCedis(c.minePesewas) }}</button>
      <p class="mt-2 text-[0.8125rem] text-ds-ink-muted">It goes ahead once every part is in. If one is missing by then, nothing changes and every part goes back in full.</p>
    </div>

    <template v-if="b.split">
      <p v-if="b.teamBudget" class="mt-1 text-sm">{{ b.teamBudget.company }} pays up to {{ formatCedis(b.teamBudget.allowancePesewas) }} a person; anyone over it pays the rest.</p>
      <ul class="mt-3 space-y-1.5">
        <li v-for="p in b.payers" :key="p.number" class="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span class="flex-1 font-semibold">{{ p.firstName }}<template v-if="p.me"> (you)</template><template v-if="b.teamBudget && p.number === 1"> for {{ b.teamBudget.company }}</template></span>
          <span v-if="p.status === 'covered'" class="text-ds-ink-muted">covered by the organiser</span>
          <span v-else-if="p.status === 'dropped'" class="text-ds-ink-muted">dropped out</span>
          <span v-else-if="p.number === 1 && view.reward?.state === 'given' && p.sharePesewas === 0" class="tag paid">Free</span>
          <template v-else-if="p.sharePesewas != null && (p.status === 'due' || p.paidPesewas)">
            <span class="font-bold">{{ formatCedis(p.sharePesewas) }}</span>
            <span :class="p.leftPesewas ? 'tag' : 'tag paid'">{{ !p.leftPesewas ? 'Paid' : deposit ? (p.nowPesewas ? `${formatCedis(p.nowPesewas)} deposit to pay` : 'Deposit paid') : `${formatCedis(p.leftPesewas)} to pay` }}</span>
          </template>
          <span v-else-if="p.status === 'due'" :class="p.state === 'paid' || p.state === 'deposit_paid' ? 'tag paid' : 'tag'">{{ STATE[p.state] }}</span>
          <span v-if="organiser && collecting && !p.me && p.status === 'due' && (p.nowPesewas ?? 0) > 0" class="flex w-full flex-wrap items-center gap-2">
            <button type="button" class="g-chip" :disabled="busy" @click="remind(p.number, p.firstName)">Remind {{ p.firstName }}</button>
            <span v-if="p.remindedAt" class="text-[0.8125rem] text-ds-ink-muted">Reminded {{ when(p.remindedAt) }}</span>
            <span v-else-if="p.unreachable" class="text-[0.8125rem] text-ds-ink-muted">I can't reach them: tell them yourself</span>
          </span>
          <span v-if="p.includes && p.sharePesewas !== 0 && (p.status === 'due' || p.paidPesewas)" class="w-full text-[0.75rem] text-ds-ink-muted">{{ p.me ? 'Your' : `${p.firstName}'s` }} share includes {{ words(p.includes) }}</span>
          <span v-if="organiser && collecting && p.number > 1 && p.status === 'due' && p.leftPesewas" class="flex w-full gap-2 pl-0">
            <button type="button" class="g-chip" :disabled="busy" @click="change('cover', p.number)">Cover {{ p.firstName }}'s share</button>
            <button v-if="!p.paidPesewas && confirmOut !== p.number" type="button" class="g-chip" :disabled="busy" @click="confirmOut = p.number">Take out of the split</button>
            <button v-else-if="!p.paidPesewas" type="button" class="g-chip" :disabled="busy" @click="change('drop', p.number); confirmOut = null">Take {{ p.firstName }} out</button>
          </span>
        </li>
      </ul>
      <div v-if="organiser && collecting" class="mt-3 space-y-2">
        <button v-if="owing.length > 1" type="button" class="g-chip" :disabled="busy" @click="remind('all')">Remind everyone who hasn't paid</button>
        <label class="g-check"><input type="checkbox" :checked="b.showAmounts" :disabled="busy" @change="showAmounts(($event.target as HTMLInputElement).checked)"> Show everyone's amounts to the group</label>
        <p class="text-[0.8125rem] text-ds-ink-muted">Each person paying gets a message (and an email where there is one) when the bill is split, and anyone still owing {{ b.reminders.lastHours }} {{ b.reminders.lastHours === 1 ? 'hour' : 'hours' }} before the deadline{{ b.pays === 'deposit' ? `, then ${b.reminders.balanceDays[0]} days and ${b.reminders.balanceDays[1]} ${b.reminders.balanceDays[1] === 1 ? 'day' : 'days'} before the rest is due` : '' }}. If there's no way to reach someone's number, I say so beside their name. You can remind someone yourself every {{ hours(b.reminders.nudgeHours) }}.</p>
      </div>
      <p v-if="note" class="mt-2 text-sm font-semibold" role="status">{{ note }}</p>
      <template v-if="mine && collecting && mine.status === 'due'">
        <button v-if="mine.nowPesewas" type="button" class="g-btn mt-3 w-full" :disabled="busy" @click="pay()">{{ deposit ? 'Pay my deposit' : 'Pay my share' }} · {{ formatCedis(mine.nowPesewas) }}</button>
        <p v-if="mine.nowPesewas" class="mt-1.5 text-[0.8125rem] text-ds-ink-muted">Mobile money or card, on Paystack. Paying, you agree to the <NuxtLink to="/terms" class="underline">booking terms</NuxtLink> the organiser agreed to when booking.</p>
        <button v-if="mine.nowPesewas && !mine.paidPesewas && mine.number > 1 && !b.teamBudget" type="button" class="mt-2 text-sm font-semibold underline" :disabled="busy" @click="confirmOut = mine.number">I can't pay</button>
        <div v-if="confirmOut === mine.number && !organiser" class="mt-2 rounded-ds-m border border-[var(--ds-line-strong)] p-3">
          <p class="text-sm">Your share goes to the others in the group, and they're shown it here.</p>
          <div class="mt-2 flex gap-2"><button type="button" class="g-chip" :disabled="busy" @click="change('drop', mine.number); confirmOut = null">Take me out</button><button type="button" class="g-chip" @click="confirmOut = null">Stay in</button></div>
        </div>
      </template>
      <p v-if="b.status === 'expired'" class="mt-2 text-sm">Not every share was in by the deadline, so the {{ b.quoteValidUntil ? 'quote ended' : 'places were let go' }}. Everyone who paid gets it back in full.</p>
      <p v-else-if="waiting && b.status === 'quoted'" class="mt-2 text-[0.8125rem] text-ds-ink-muted">The booking is confirmed when the last {{ deposit ? 'deposit' : 'share' }} is in; if one is missing at the deadline, the quote ends and everyone who paid is refunded.</p>
      <p v-else-if="waiting" class="mt-2 text-[0.8125rem] text-ds-ink-muted">The places are held until then. The booking is confirmed when the last {{ deposit ? 'deposit' : 'share' }} is in; if one is missing at the deadline, the places go and everyone who paid is refunded.</p>
    </template>

    <template v-else-if="canChoose">
      <p v-if="quote" class="mt-2 text-sm">The host's price is in. Pay it all, or split it so each person pays their own share. <b>The quote is open until the end of {{ day(b.quoteValidUntil!) }}</b>; a split gives everyone until its own deadline, never after that.</p>
      <p v-else class="mt-2 text-sm">Pay it all in one go, or split it so each person pays their own share. <b>Choose by {{ when(b.deadline!) }}</b>: the places are held until then, and a split holds them longer, until its own deadline.</p>
      <div v-if="!choosing" class="mt-3 flex flex-wrap gap-2">
        <a v-if="b.link" :href="b.link" class="g-chip inline-flex items-center">I'll pay it all</a>
        <button type="button" class="g-chip" :disabled="!candidates.length" @click="choosing = true">Split it</button>
      </div>
      <p v-if="!candidates.length" class="mt-2 text-[0.8125rem] text-ds-ink-muted">To split, friends join the plan and tap I'm coming first.</p>
      <div v-if="choosing" class="mt-3 space-y-3">
        <fieldset>
          <legend class="text-sm font-bold">How to split</legend>
          <label v-if="view.budget" class="g-check"><input v-model="method" type="radio" value="allowance"> {{ view.budget.company }} pays up to {{ formatCedis(view.budget.allowancePesewas) }} each; anyone over pays the rest</label>
          <label class="g-check"><input v-model="method" type="radio" value="equal"> Equal shares</label>
          <label class="g-check"><input v-model="method" type="radio" value="choices"> By what each person joins</label>
          <label class="g-check"><input v-model="method" type="radio" value="custom"> Amounts I choose</label>
        </fieldset>
        <p v-if="method === 'allowance'" class="text-sm">{{ bookerName === 'You' ? 'You pay' : `${bookerName} pays` }} for {{ view.budget?.company }} in one payment, with one receipt for the company. Each person over the allowance pays the rest with their own receipt.</p>
        <fieldset v-if="method !== 'allowance'">
          <legend class="text-sm font-bold">Who pays a share ({{ bookerName === 'You' ? 'you do too' : `${bookerName}, who booked, does too` }})</legend>
          <label v-for="r in candidates" :key="r.id" class="g-check"><input v-model="picked" type="checkbox" :value="r.memberId"> {{ r.firstName }}</label>
        </fieldset>
        <div v-if="method === 'custom'" class="space-y-2">
          <p class="text-sm">The shares must come to {{ formatCedis(b.totalPesewas) }}.</p>
          <label class="flex items-center gap-2 text-sm"><span class="w-24">{{ bookerName }}</span><input v-model="amounts.booker" class="g-input min-w-0 flex-1" inputmode="decimal" placeholder="GH₵"></label>
          <label v-for="id in picked" :key="id" class="flex items-center gap-2 text-sm"><span class="w-24">{{ nameOfMember(id) }}</span><input v-model="amounts[id]" class="g-input min-w-0 flex-1" inputmode="decimal" placeholder="GH₵"></label>
        </div>
        <button type="button" class="g-chip" :disabled="busy || (method !== 'allowance' && !picked.length)" @click="look">See the shares</button>
        <div v-if="preview" class="rounded-ds-m border border-[var(--ds-line-strong)] p-3 text-sm">
          <p v-for="s in preview.shares" :key="s.number" class="flex justify-between"><span>{{ s.firstName ?? (preview.teamBudget ? `${preview.teamBudget.company} (${bookerName === 'You' ? 'you pay' : bookerName})` : bookerName) }}</span><b>{{ formatCedis(s.sharePesewas) }}</b></p>
          <p class="mt-2">Everyone pays by {{ when(preview.deadline) }}{{ quote ? '.' : '; the places are held until then.' }}</p>
          <button type="button" class="g-btn mt-3 w-full" :disabled="busy" @click="confirm">Split it like this</button>
        </div>
      </div>
    </template>
    <p v-else-if="b.status === 'requested'" class="mt-2 text-sm">The host is pricing the day. Once the quote comes, {{ organiser ? 'you can pay it all or split it here' : 'the organisers can split it here' }}.</p>
    <p v-else-if="b.status === 'expired'" class="mt-2 text-sm">{{ b.quoteValidUntil ? 'Nothing was paid or split before the quote ran out.' : 'Nothing was paid or split in time, so the places were let go.' }} Book again from <b>Change or book</b>.</p>
    <p v-else-if="organiser && b.link" class="mt-2 text-sm"><a :href="b.link" class="font-semibold underline">Open the booking</a></p>
    <p v-if="error" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.money { padding: 1rem; border: 2px solid var(--theme-accent); border-radius: 20px; background: #fff; color: var(--ds-ink); }
.g-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase; color: var(--ds-ink-muted); }
.tag { padding: 1px 8px; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.75rem; font-weight: 700; }
.tag.paid { background: var(--ds-calm); }
.g-check { display: flex; align-items: center; gap: 0.625rem; min-height: 44px; font-size: 0.9375rem; }
.g-check input { width: 1.25rem; height: 1.25rem; accent-color: var(--theme-accent); }
.g-input { min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 12px; font-size: 1rem; color: var(--ds-ink); background: #fff; }
.g-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.g-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 800; }
.g-btn:disabled, .g-chip:disabled { opacity: 0.6; }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
