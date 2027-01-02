<script setup lang="ts">
/**
 * A partner's Home (#64, D168, D169; design A on the design canvas, "Partner
 * logins (#64)"): every booking to answer as a card with Yes and No, then the
 * next 7 days, then what they're owed. Yes is one tap; No is a second step
 * with a reason, because it cancels and refunds the guest's whole booking
 * (D80). docs/manual/23-partners.md
 */
import { formatCedis } from '../../../catalogue/shared/utils/money'
import { PARTNER_REASONS, SURPRISE_PARTNER_NOTE, answerBy, unitsText, type PartnerReason } from '../../shared/utils/partnerPortal'
import { shortDay } from '../../shared/utils/shortDay'
import { fetchProblem } from '../../shared/utils/staff'
import type { TodayStop } from './PartnerToday.vue'

interface Stop { lineId: string, code: string, host: string, label: string, onDate: string, startTime: string, units: number | null, unitLabel: string | null, unitNetPesewas: number | null, ratesVary?: boolean, toPartnerPesewas: number | null, bookingMode: string, partnerDueAt: string | null, state: string, surprise?: boolean, /** An airport pick-up's flight (#540) */ arrival?: { flight: string, at: string, people: number, childSeats: number, bags: number, out?: true, nextDay?: true } | null }
/** A move a guest asked for because of the weather (#135, D181) */
interface Move { lineId: string, code: string, label: string, onDate: string, startTime: string, moveTo: string, surprise?: boolean }
/** A weather change a guest asked for (#590, D261): the next day, one more night, or a swap; the roles this partner answers for */
interface Change { id: string, code: string, words: string, roles: Array<'stop' | 'stay' | 'swap'>, others: string, surprise?: boolean }
interface Home { asks: Stop[], comingUp: Stop[], moves?: Move[], changes?: Change[], today?: TodayStop[], owedPesewas: number, affiliateOwedPesewas: number | null, canAnswer: boolean, partner: string }

const props = defineProps<{ slug: string }>()
const toast = useToast()
const { data, error, refresh } = await useFetch<Home>(() => `/api/partner/${props.slug}/home`)

// The countdown moves on its own; the list is fetched again every minute so a stop answered elsewhere leaves it
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
let ticks = 0
onMounted(() => {
  tick = setInterval(() => {
    now.value = Date.now()
    if (++ticks % 2 === 0 && !busy.value && !saying.value) refresh()
  }, 30_000)
})
onBeforeUnmount(() => clearInterval(tick))

const left = (due: string | null) => due ? Math.max(0, Date.parse(due) - now.value) : 0
const leftText = (due: string | null) => {
  const m = Math.ceil(left(due) / 60_000)
  if (m <= 0) return 'time is up'
  if (m < 60) return `${m} min left`
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m / 60} h left`
}
const urgent = (due: string | null) => left(due) < 2 * 3_600_000
const money = (p: number | null) => p == null ? 'Rate to be confirmed' : formatCedis(p)
const why = (s: Stop) => s.bookingMode === 'on_request' ? 'Sold on request.' : 'Asked because the day\'s instant places are sold.'
const hosts = computed(() => new Set([...(data.value?.asks ?? []), ...(data.value?.comingUp ?? [])].map(s => s.host)).size)

const busy = ref('')
const done = ref<Stop | null>(null)
async function answerMove(m: Move, answer: 'yes' | 'no') {
  busy.value = m.lineId
  try {
    await $fetch(`/api/partner/${props.slug}/lines/${m.lineId}/move`, { method: 'POST', body: { answer } })
    toast.add({ title: answer === 'yes' ? `Moved to ${m.moveTo}` : 'Kept as it was', color: 'success' })
  }
  catch (e) {
    toast.add({ title: 'Not answered', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = ''
    await refresh()
  }
}
async function answerChange(c: Change, answer: 'yes' | 'no') {
  busy.value = c.id
  try {
    await $fetch(`/api/partner/${props.slug}/weather-changes/${c.id}`, { method: 'POST', body: { answer } })
    toast.add({ title: answer === 'yes' ? 'Yes sent' : 'Kept as it was', color: 'success' })
  }
  catch (e) {
    toast.add({ title: 'Not answered', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = ''
    await refresh()
  }
}
const asked = (c: Change) => c.roles.map(r => r === 'stay' ? 'one more night at your stay' : r === 'swap' ? 'your stop instead' : 'your stop on the next day').join(' and ')
async function yes(s: Stop) {
  busy.value = s.lineId
  try {
    await $fetch(`/api/partner/${props.slug}/lines/${s.lineId}/answer`, { method: 'POST', body: { answer: 'accept' } })
    done.value = s
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not answered', description: fetchProblem(e).message, color: 'error' })
    await refresh()
  }
  finally {
    busy.value = ''
  }
}

const saying = ref<Stop | null>(null)
const reason = ref<PartnerReason>('full')
const reasons = Object.entries(PARTNER_REASONS).map(([value, label]) => ({ value, label }))
function askNo(s: Stop) {
  reason.value = 'full'
  saying.value = s
}
async function no() {
  const s = saying.value
  if (!s) return
  busy.value = s.lineId
  try {
    await $fetch(`/api/partner/${props.slug}/lines/${s.lineId}/answer`, { method: 'POST', body: { answer: 'decline', reason: reason.value, confirm: true } })
    toast.add({ title: 'You said no', description: `${s.label}, ${shortDay(s.onDate)}: the guest's booking is cancelled and refunded.`, color: 'neutral' })
    saying.value = null
    done.value = null
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not answered', description: fetchProblem(e).message, color: 'error' })
    saying.value = null
    await refresh()
  }
  finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="flex flex-col gap-4 max-w-xl">
    <UAlert v-if="error" color="error" variant="subtle" title="Could not load your bookings" :description="error.statusMessage || error.message" />
    <template v-else-if="data">
      <div class="flex flex-col gap-1">
        <h2 class="text-2xl font-extrabold text-highlighted">
          {{ data.asks.length === 0 ? 'Nothing to answer' : data.asks.length === 1 ? '1 booking to answer' : `${data.asks.length} bookings to answer` }}
        </h2>
        <p class="text-sm text-muted">
          {{ data.asks.length ? 'Guests have paid. Say yes or no before the time on each one.' : 'When a guest pays for one of your stops that needs your yes, it shows here and we text and email you.' }}
        </p>
      </div>

      <UAlert
        v-if="done"
        color="success"
        variant="subtle"
        icon="i-lucide-circle-check"
        title="Booked. Thank you."
        :description="`${done.label}, ${shortDay(done.onDate)}${done.startTime ? ` at ${done.startTime}` : ''}, ${unitsText(done.units, done.unitLabel)}. ${done.toPartnerPesewas != null ? `${formatCedis(done.toPartnerPesewas)} goes on your payout the Monday after.` : ''} The guest's booking page now shows it confirmed.`"
        close
        @update:open="done = null"
      />

      <UAlert v-if="data.asks.length && !data.canAnswer" color="neutral" variant="subtle" icon="i-lucide-info" title="Only your organisation's owners and admins can answer" description="You can see what's waiting. Ask one of them to answer before the time." />

      <article
        v-for="s in data.asks"
        :key="s.lineId"
        class="rounded-xl border bg-elevated p-4 flex flex-col gap-3"
        :class="urgent(s.partnerDueAt) ? 'border-warning' : 'border-default'"
        :aria-label="`${s.label}, ${shortDay(s.onDate)}`"
      >
        <p v-if="s.surprise" class="flex items-center gap-2 rounded-lg bg-error px-3 py-2 text-sm font-bold text-inverted">
          <UIcon name="i-lucide-gift" class="size-4 shrink-0" />
          {{ SURPRISE_PARTNER_NOTE }}
        </p>
        <div class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold" :class="urgent(s.partnerDueAt) ? 'bg-warning/10 text-warning' : 'bg-muted text-muted'">
          <UIcon name="i-lucide-clock" class="size-4 shrink-0" />
          <span>Answer by {{ s.partnerDueAt ? answerBy(s.partnerDueAt, new Date(now)) : '—' }} · {{ leftText(s.partnerDueAt) }}</span>
        </div>
        <div class="flex flex-col">
          <h3 class="text-xl font-extrabold text-highlighted leading-tight">
            {{ s.label }}
          </h3>
          <span><b>{{ shortDay(s.onDate) }}{{ s.startTime ? `, ${s.startTime}` : '' }}</b> · {{ unitsText(s.units, s.unitLabel) }}</span>
          <span v-if="s.arrival" class="font-semibold">{{ arrivalWords(s.arrival) }}</span>
        </div>
        <div class="flex items-baseline justify-between rounded-lg bg-muted px-3 py-2">
          <span class="text-sm">You're paid</span>
          <span class="text-lg font-extrabold">{{ money(s.toPartnerPesewas) }}</span>
        </div>
        <p class="text-sm text-muted">
          <template v-if="s.toPartnerPesewas != null && s.units">
            {{ s.ratesVary ? `${s.units} ${s.units === 1 ? 'room night' : 'room nights'} at your weekday, weekend and peak rates` : `${s.units} × ${formatCedis(s.unitNetPesewas)}` }}.
          </template>
          {{ why(s) }} Booking <span class="whitespace-nowrap">{{ s.code }}</span><template v-if="hosts > 1">
            for {{ s.host }}
          </template>.
        </p>
        <p v-if="data.canAnswer && s.partnerDueAt && left(s.partnerDueAt) === 0" class="text-sm font-bold text-muted">
          The time ran out, so this counts as no. It leaves this list within a minute.
        </p>
        <div v-else-if="data.canAnswer" class="flex flex-col gap-2">
          <UButton block size="xl" label="Yes, we can" :loading="busy === s.lineId" :disabled="!!busy && busy !== s.lineId" @click="yes(s)" />
          <UButton block size="lg" color="neutral" variant="outline" label="No, we can't" :disabled="!!busy" @click="askNo(s)" />
        </div>
      </article>

      <p v-if="data.asks.length" class="text-sm text-muted px-1">
        No answer by the time shown counts as no: the guest's booking is cancelled and refunded.
      </p>

      <!-- Moves asked because of the weather (#135, D181) -->
      <article v-for="m in data.moves ?? []" :key="`move-${m.lineId}`" class="rounded-xl border border-warning bg-elevated p-4 flex flex-col gap-3" :aria-label="`Move ${m.label}, ${shortDay(m.onDate)}`">
        <p class="flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm font-bold text-warning">
          <UIcon name="i-lucide-cloud-rain" class="size-4 shrink-0" />
          Weather: the guest asks to move this
        </p>
        <p v-if="m.surprise" class="flex items-center gap-2 rounded-lg bg-error px-3 py-2 text-sm font-bold text-inverted">
          <UIcon name="i-lucide-gift" class="size-4 shrink-0" />
          {{ SURPRISE_PARTNER_NOTE }}
        </p>
        <div class="flex flex-col">
          <h3 class="text-xl font-extrabold text-highlighted leading-tight">{{ m.label }}</h3>
          <span><b>{{ shortDay(m.onDate) }}: {{ m.startTime.slice(0, 5) }} → {{ m.moveTo }}</b> · {{ m.code }}</span>
        </div>
        <p class="text-sm text-muted">Nothing changes unless you say yes. The guest's places move with it.</p>
        <div v-if="data.canAnswer" class="flex flex-col gap-2">
          <UButton block size="xl" :label="`Yes, move it to ${m.moveTo}`" :loading="busy === m.lineId" :disabled="!!busy && busy !== m.lineId" @click="answerMove(m, 'yes')" />
          <UButton block size="lg" color="neutral" variant="outline" :label="`No, keep ${m.startTime.slice(0, 5)}`" :disabled="!!busy" @click="answerMove(m, 'no')" />
        </div>
      </article>

      <!-- Weather changes (#590, D261): the next day, one more night, or a swap -->
      <article v-for="c in data.changes ?? []" :key="`change-${c.id}`" class="rounded-xl border border-warning bg-elevated p-4 flex flex-col gap-3" :aria-label="`Weather change, ${c.code}`">
        <p class="flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm font-bold text-warning">
          <UIcon name="i-lucide-cloud-rain" class="size-4 shrink-0" />
          Weather: the guest asks for {{ asked(c) }}
        </p>
        <p v-if="c.surprise" class="flex items-center gap-2 rounded-lg bg-error px-3 py-2 text-sm font-bold text-inverted">
          <UIcon name="i-lucide-gift" class="size-4 shrink-0" />
          {{ SURPRISE_PARTNER_NOTE }}
        </p>
        <div class="flex flex-col">
          <h3 class="text-xl font-extrabold text-highlighted leading-tight">{{ c.words }}</h3>
          <span>{{ c.code }}</span>
        </div>
        <p class="text-sm text-muted">Nothing changes unless you say yes{{ c.others ? `, and ${c.others} say yes too` : '' }}. Then the places are held for the guest, and it's confirmed once they pay any difference.</p>
        <div v-if="data.canAnswer" class="flex flex-col gap-2">
          <UButton block size="xl" label="Yes, we can" :loading="busy === c.id" :disabled="!!busy && busy !== c.id" @click="answerChange(c, 'yes')" />
          <UButton block size="lg" color="neutral" variant="outline" label="No, keep it as it is" :disabled="!!busy" @click="answerChange(c, 'no')" />
        </div>
      </article>

      <!-- On the day (#132, D205): status taps the guest sees -->
      <PartnerToday v-if="data.today?.length" :slug="slug" :stops="data.today" :can-answer="data.canAnswer" class="mt-2" @changed="refresh()" />

      <section class="flex flex-col mt-2" aria-labelledby="coming-up">
        <h2 id="coming-up" class="text-xs font-bold uppercase tracking-wide text-muted pb-1">
          Coming up this week
        </h2>
        <p v-if="!data.comingUp.length" class="text-sm text-muted py-3 border-t border-default">
          Nothing booked in the next 7 days.
        </p>
        <div v-for="s in data.comingUp" :key="s.lineId" class="flex justify-between gap-3 py-3 border-t border-default text-sm">
          <span><b>{{ shortDay(s.onDate) }}{{ s.startTime ? `, ${s.startTime}` : '' }}</b><br>{{ s.label }} · {{ unitsText(s.units, s.unitLabel) }}<template v-if="s.arrival"><br>{{ arrivalWords(s.arrival) }}</template><template v-if="s.surprise"><br><b class="text-error">Surprise: don't contact the person it's for</b></template></span>
          <UBadge color="success" variant="subtle" class="shrink-0 self-start" :label="s.state === 'said_yes' ? 'You said yes' : 'Booked'" />
        </div>
        <ULink :to="`/admin/${slug}/partner/trips`" class="font-bold text-primary py-3 border-t border-default">
          All trips
        </ULink>
      </section>

      <section class="flex items-center justify-between gap-4 rounded-xl border border-default bg-elevated px-4 py-3">
        <span class="flex flex-col"><span class="text-sm text-muted">Owed to you, not paid yet</span><span class="text-lg font-extrabold">{{ formatCedis(data.owedPesewas + (data.affiliateOwedPesewas ?? 0)) }}</span><span v-if="data.affiliateOwedPesewas" class="text-sm text-muted">{{ data.owedPesewas ? `${formatCedis(data.owedPesewas)} for your stops, ${formatCedis(data.affiliateOwedPesewas)} as an affiliate` : 'All as an affiliate' }}</span></span>
        <ULink :to="`/admin/${slug}/partner/money`" class="shrink-0 font-bold text-primary">Your money</ULink>
      </section>

      <!-- Their launch kit, while there is one (#1364) -->
      <PartnerLaunchKit v-if="data.canAnswer" :slug="slug" />
    </template>

    <UModal :open="!!saying" :title="saying ? `Say no to ${saying.label} on ${shortDay(saying.onDate)}?` : ''" @update:open="v => { if (!v) saying = null }">
      <template #body>
        <div class="flex flex-col gap-4">
          <URadioGroup v-model="reason" legend="Why? (the guest isn't told)" :items="reasons" size="lg" />
          <UAlert color="error" variant="subtle" icon="i-lucide-triangle-alert" title="The guest's whole booking is cancelled and every cedi refunded." description="This can't be taken back." />
        </div>
      </template>
      <template #footer>
        <div class="flex flex-col-reverse sm:flex-row gap-2 w-full sm:justify-end">
          <UButton color="neutral" variant="outline" size="lg" label="Keep it, go back" :disabled="!!busy" @click="saying = null" />
          <UButton color="error" size="lg" label="Yes, say no" :loading="!!busy" @click="no" />
        </div>
      </template>
    </UModal>
  </div>
</template>
