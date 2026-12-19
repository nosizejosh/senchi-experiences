<script setup lang="ts">
/**
 * Weather on the booking page (#135, D181; canvas "Weather-aware plans", the
 * mix chosen 16 Dec): for each outdoor stop whose forecast crosses the
 * partner's lines, one suggestion (the closest dry departure with room) with
 * Move, Other options and Keep; then what happened to the move. Nothing
 * moves until the partner says yes.
 * Weather changes (#590, D261; canvas "Weather next (#590)", A): before the
 * stop's day, "Keep <day> dry" offers the next day and indoor swaps, each
 * priced by the server; the guest asks, every supplier says yes, then the
 * places are held and the guest pays the difference by a time (or the change
 * applies at once, with any money owed back). Guest page: no Nuxt UI.
 */
import { ghCedis, differenceWords, names, whenWords } from '../../shared/utils/weatherChange'

interface Option { time: string, rainMm: number | null, windKmh: number | null, room: boolean, over: boolean }
interface Weather { checkedAt: string, rainMm: number | null, windKmh: number | null, tempC: number | null, over: boolean, better: { time: string } | null, askable?: boolean, options: Option[] }
interface Line { product: string, day: number, label: string, date: string, startTime: string | null, status: string, weather?: Weather | null, weatherKept?: boolean, move?: { to: string | null, answer: string | null } | null }
interface Change { id: string, product: string, day: number, label: string, kind: 'next_day' | 'swap', status: string, endedReason: string | null, toDate: string, toTime: string, extraNight: boolean, swapLabel: string | null, differencePesewas: number, payPesewas: number, backPesewas: number, holdUntil: string | null, refundSent: boolean, suppliers: Array<{ name: string, role: string, answer: string | null }> }
interface NextDay { toDate: string, toTime: string, extraNight: boolean, stayLabel: string | null, rainMm: number | null, windKmh: number | null, differencePesewas: number, suppliers: string[] }
interface Swap { product: string, label: string, toTime: string, differencePesewas: number, refundPesewas: number, supplier: string }
interface Offers { why: string | null, nextDay: NextDay | null, nextDayWhy: string | null, swaps: Swap[] }

const props = defineProps<{ lines: Line[], code: string, token: string, changes?: Change[] }>()
const emit = defineEmits<{ changed: [] }>()

const key = (l: { product: string, day: number }) => `${l.product}-${l.day}`
/* The latest change of each stop; one still open, or finished in a way the guest should see */
const changeOf = (l: Line) => (props.changes ?? []).find(c => key(c) === key(l))
const changeShown = (c: Change) => ['asked', 'held', 'applied'].includes(c.status)
/* A change that didn't happen: a note above the forecast, so another choice can still be asked */
const changeEnded = (l: Line) => { const c = changeOf(l); return c && (c.status === 'declined' || (c.status === 'ended' && c.endedReason !== 'booking_ended')) ? c : null }
/* A move waiting, a move made, a no not yet acknowledged, or a warning not yet answered */
const warning = (l: Line) => !!l.weather?.over && !l.weatherKept
const shown = computed(() => props.lines.filter(l => l.status !== 'cancelled' && l.status !== 'declined' && ((l.move && (!l.move.answer || l.move.answer === 'yes')) || warning(l) || (changeOf(l) && changeShown(changeOf(l)!)))))
/* A swap applied: its stop has left the lines, so the change shows on its own */
const swapped = computed(() => (props.changes ?? []).filter(c => c.kind === 'swap' && c.status === 'applied' && !props.lines.some(l => key(l) === key(c) && l.status !== 'cancelled')))
const open = ref<string | null>(null)
const busy = ref(false)
const problem = ref<string | null>(null)
const time = (l: Line) => (l.startTime ?? '').slice(0, 5)
const words = (o: { rainMm: number | null, windKmh: number | null }) => [o.rainMm != null && o.rainMm > 0 ? `rain ${o.rainMm} mm` : 'dry', o.windKmh != null ? `wind ${o.windKmh} km/h` : null].filter(Boolean).join(', ')
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const checked = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })
const until = (iso: string | null) => iso ? new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' }) : ''
const fail = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'That didn\'t work. Check your connection and try again.'

async function choose(l: Line, body: { keep: true } | { to: string }) {
  busy.value = true
  problem.value = null
  try {
    await $fetch(`/api/bookings/${props.code}/weather`, { method: 'POST', body: { token: props.token, product: l.product, day: l.day, ...body } })
    open.value = null
    emit('changed')
  }
  catch (e) {
    problem.value = fail(e)
  }
  finally {
    busy.value = false
  }
}

/* "Keep <day> dry" (#590, D261): the priced choices, fetched when a stop can still change */
const offers = ref<Record<string, Offers | 'loading' | 'failed'>>({})
const picked = ref<Record<string, string>>({})
const canChange = (l: Line) => !!l.weather?.askable && warning(l) && !l.move && !(changeOf(l) && ['asked', 'held', 'applied'].includes(changeOf(l)!.status))
async function loadOffers(l: Line) {
  const k = key(l)
  if (offers.value[k] && offers.value[k] !== 'failed') return
  offers.value[k] = 'loading'
  try {
    offers.value[k] = await $fetch<Offers>(`/api/bookings/${props.code}/weather-change`, { query: { token: props.token, product: l.product, day: l.day } })
  }
  catch {
    offers.value[k] = 'failed'
  }
}
onMounted(() => { for (const l of shown.value) if (canChange(l)) loadOffers(l) })
watch(shown, list => { for (const l of list) if (canChange(l)) loadOffers(l) })
const offerOf = (l: Line): Offers | null => { const o = offers.value[key(l)]; return o && o !== 'loading' && o !== 'failed' ? o : null }
const hasChoices = (o: Offers | null) => !!o && !o.why && (!!o.nextDay || o.swaps.length > 0)
/* Who must say yes for the picked choice, by name */
function askWho(l: Line): string[] {
  const o = offerOf(l)
  const p = picked.value[key(l)]
  if (!o || !p) return []
  if (p === 'next_day') return o.nextDay?.suppliers ?? []
  const s = o.swaps.find(x => `swap:${x.product}` === p)
  return s ? [s.supplier] : []
}
async function ask(l: Line) {
  const p = picked.value[key(l)]
  if (!p) return
  busy.value = true
  problem.value = null
  try {
    await $fetch(`/api/bookings/${props.code}/weather-change`, { method: 'POST', body: { token: props.token, product: l.product, day: l.day, ...(p === 'next_day' ? { kind: 'next_day' } : { kind: 'swap', swap: p.slice(5) }) } })
    emit('changed')
  }
  catch (e) {
    problem.value = fail(e)
    delete offers.value[key(l)]
    loadOffers(l)
  }
  finally {
    busy.value = false
  }
}
async function payChange(c: Change) {
  busy.value = true
  problem.value = null
  try {
    const r = await $fetch<{ authorizationUrl: string }>(`/api/bookings/${props.code}/weather-change/pay`, { method: 'POST', body: { token: props.token, change: c.id } })
    window.location.assign(r.authorizationUrl)
  }
  catch (e) {
    problem.value = fail(e)
    busy.value = false
    emit('changed')
  }
}
const what = (c: Change) => c.kind === 'swap' ? `${c.swapLabel}, ${whenWords(c.toDate, c.toTime)}` : `${c.label} on ${whenWords(c.toDate, c.toTime)}${c.extraNight ? ', with one more night' : ''}`
const waitingOn = (c: Change) => c.suppliers.filter(s => !s.answer).map(s => s.name)
</script>

<template>
  <div v-if="shown.length || swapped.length" class="space-y-3">
    <section v-for="l in shown" :key="key(l)" class="wx" :aria-label="`Weather for ${l.label}`">
      <!-- A weather change (#590, D261) -->
      <template v-if="changeOf(l) && changeShown(changeOf(l)!) && !l.move">
        <template v-if="changeOf(l)!.status === 'asked'">
          <p class="wx-label">Change asked</p>
          <p class="mt-1 font-extrabold">I've asked for {{ what(changeOf(l)!) }}.</p>
          <ul class="mt-2 space-y-1 text-sm">
            <li v-for="s in changeOf(l)!.suppliers" :key="s.name + s.role" class="flex justify-between gap-2">
              <span>{{ s.name }} · {{ s.role === 'stay' ? 'one more night' : s.role === 'swap' ? 'the swap' : 'the stop' }}</span>
              <b>{{ s.answer === 'yes' ? 'Yes' : 'Waiting' }}</b>
            </li>
          </ul>
          <p class="mt-2 text-sm">{{ differenceWords(changeOf(l)!.differencePesewas) }}. Nothing moves or is charged until {{ waitingOn(changeOf(l)!).length > 1 ? 'they all say' : 'they say' }} yes; your plan stays at {{ time(l) }} until then.</p>
        </template>
        <template v-else-if="changeOf(l)!.status === 'held'">
          <p class="wx-label">Held for you until {{ until(changeOf(l)!.holdUntil) }}</p>
          <p class="mt-1 text-[1.0625rem] font-extrabold leading-snug">{{ capital(what(changeOf(l)!)) }} is yours once you pay {{ ghCedis(changeOf(l)!.payPesewas) }}.</p>
          <button type="button" class="wx-main mt-3 w-full" :disabled="busy" @click="payChange(changeOf(l)!)">Pay {{ ghCedis(changeOf(l)!.payPesewas) }}</button>
          <p class="mt-2 text-[0.8125rem]">Not paid by {{ until(changeOf(l)!.holdUntil) }}? The plan stays at {{ time(l) }}, nothing is charged, and the places go back.</p>
        </template>
        <template v-else-if="changeOf(l)!.status === 'applied'">
          <p class="wx-label">Changed</p>
          <p class="mt-1 font-extrabold">{{ capital(what(changeOf(l)!)) }}.</p>
          <p v-if="changeOf(l)!.backPesewas > 0" class="mt-1 text-sm">{{ ghCedis(changeOf(l)!.backPesewas) }} back to you by the terms{{ changeOf(l)!.refundSent ? ', on its way to how you paid. Usually 1 to 3 days.' : '. I\'ll tell you when it\'s on its way.' }}</p>
        </template>
      </template>
      <template v-else-if="l.move && !l.move.answer">
        <p class="wx-label">Move asked</p>
        <p class="mt-1 font-extrabold">I've asked them to move {{ l.label }} to {{ l.move.to }}.</p>
        <p class="mt-1 text-sm">Your plan stays at {{ time(l) }} until they say yes. I'll show their answer here.</p>
      </template>
      <template v-else-if="l.move?.answer === 'yes'">
        <p class="wx-label">Moved</p>
        <p class="mt-1 font-extrabold">{{ l.label }} is now at {{ time(l) }}.</p>
      </template>
      <template v-else-if="l.move?.answer === 'no'">
        <p class="wx-label">They can't move it</p>
        <p class="mt-1 font-extrabold">{{ l.label }} stays at {{ time(l) }}.</p>
        <p class="mt-1 text-sm">Your booking's terms still apply. Use Ask a person at the top if you'd rather change something else.</p>
        <button type="button" class="wx-quiet mt-2" :disabled="busy" @click="choose(l, { keep: true })">OK, keep {{ time(l) }}</button>
      </template>
      <template v-else-if="l.weather && !l.move">
        <p v-if="changeEnded(l)" class="wx-note mb-2 text-sm"><b>{{ changeEnded(l)!.status === 'declined' ? 'They can\'t do it' : changeEnded(l)!.endedReason === 'unpaid' ? 'The time to pay ran out' : 'Not changed' }}:</b> {{ l.label }} stays at {{ time(l) }}, and nothing was charged.</p>
        <p class="wx-label">Weather on {{ l.label }}</p>
        <p class="mt-1 text-[1.0625rem] font-extrabold leading-snug">
          {{ capital(words(l.weather)) }} forecast at {{ time(l) }}.<template v-if="l.weather.askable && l.weather.better"> I'd move it to {{ l.weather.better.time }}.</template>
        </p>
        <p class="mt-1 text-[0.8125rem]">Forecast from MET Norway, checked {{ checked(l.weather.checkedAt) }}.{{ l.weather.askable ? ' The partner confirms any move.' : ' Use Ask a person at the top if you\'d like to change anything.' }}</p>
        <button v-if="l.weather.askable && l.weather.better" type="button" class="wx-main mt-3 w-full" :disabled="busy" @click="choose(l, { to: l.weather.better.time })">Move to {{ l.weather.better.time }}</button>
        <div class="mt-1 flex justify-between gap-2">
          <button v-if="l.weather.askable && l.weather.options.length" type="button" class="wx-link" :aria-expanded="open === key(l)" @click="open = open === key(l) ? null : key(l)">Other options</button>
          <button type="button" class="wx-link" :disabled="busy" @click="choose(l, { keep: true })">Keep {{ time(l) }}</button>
        </div>
        <ul v-if="open === key(l)" class="mt-2 space-y-2">
          <li v-for="o in l.weather.options" :key="o.time">
            <button type="button" class="wx-opt" :disabled="busy || !o.room" @click="choose(l, { to: o.time })">
              <b>{{ o.time }}</b>
              <span class="flex-1 text-left">{{ words(o) }}</span>
              <span class="text-[0.8125rem]">{{ !o.room ? 'Not possible' : o.over ? 'Also wet' : 'Ask for this' }}</span>
            </button>
          </li>
        </ul>

        <!-- Keep the day dry (#590, D261): the next day and indoor swaps, priced by the server -->
        <div v-if="canChange(l) && hasChoices(offerOf(l))" class="wx-more mt-3">
          <h3 class="text-[0.9375rem] font-extrabold">Keep {{ weekday(l.date) }} dry</h3>
          <p class="mt-0.5 text-[0.8125rem]">I've priced each one. Nothing moves or is charged until they say yes.</p>
          <fieldset class="mt-2 space-y-2">
            <legend class="sr-only">Ways to keep {{ weekday(l.date) }} dry</legend>
            <label v-if="offerOf(l)!.nextDay" class="wx-choice">
              <input v-model="picked[key(l)]" type="radio" :name="`wx-${key(l)}`" value="next_day">
              <span class="flex-1">
                <b class="block">{{ l.label }} on {{ weekday(offerOf(l)!.nextDay!.toDate) }} at {{ offerOf(l)!.nextDay!.toTime }}</b>
                <span class="block text-[0.8125rem]">{{ capital(words(offerOf(l)!.nextDay!)) }}<template v-if="offerOf(l)!.nextDay!.extraNight"> · {{ offerOf(l)!.nextDay!.stayLabel }} one more night, {{ weekday(l.date) }}</template></span>
                <span class="block text-[0.8125rem]"><b>{{ differenceWords(offerOf(l)!.nextDay!.differencePesewas) }}</b><template v-if="offerOf(l)!.nextDay!.differencePesewas > 0"> · you pay it once they say yes</template></span>
              </span>
            </label>
            <label v-for="s in offerOf(l)!.swaps" :key="s.product" class="wx-choice">
              <input v-model="picked[key(l)]" type="radio" :name="`wx-${key(l)}`" :value="`swap:${s.product}`">
              <span class="flex-1">
                <b class="block">Swap for {{ s.label }}</b>
                <span class="block text-[0.8125rem]">Indoors · {{ whenWords(l.date, s.toTime) }}</span>
                <span class="block text-[0.8125rem]"><b>{{ differenceWords(s.differencePesewas) }}</b><template v-if="s.refundPesewas > 0"> · {{ ghCedis(s.refundPesewas) }} of {{ l.label }} back by its terms</template><template v-if="s.differencePesewas > 0"> · you pay it once they say yes</template></span>
              </span>
            </label>
          </fieldset>
          <button type="button" class="wx-main mt-3 w-full" :disabled="busy || !picked[key(l)]" @click="ask(l)">{{ picked[key(l)] ? `Ask ${names(askWho(l))}` : 'Pick one to ask' }}</button>
          <p v-if="askWho(l).length > 1" class="mt-1 text-center text-[0.8125rem]">Both have to say yes, before anything is held or charged.</p>
        </div>
      </template>
      <p v-if="problem" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
    </section>
    <!-- A stop swapped for an indoor one (#590, D261): it left the plan, so the change shows here -->
    <section v-for="c in swapped" :key="c.id" class="wx" :aria-label="`Weather change for ${c.label}`">
      <p class="wx-label">Changed</p>
      <p class="mt-1 font-extrabold">{{ c.label }} swapped for {{ what(c) }}.</p>
      <p v-if="c.backPesewas > 0" class="mt-1 text-sm">{{ ghCedis(c.backPesewas) }} back to you by the terms{{ c.refundSent ? ', on its way to how you paid. Usually 1 to 3 days.' : '. I\'ll tell you when it\'s on its way.' }}</p>
    </section>
  </div>
</template>

<style scoped>
.wx { padding: 0.875rem 1rem; border: 2px solid var(--ds-warning); border-radius: 20px; background: var(--ds-surface-tint); color: var(--ds-ink); }
.wx-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.03em; text-transform: uppercase; color: var(--ds-warning); }
.wx-main { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.wx-main:disabled { opacity: 0.6; }
.wx-quiet { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; }
.wx-link { min-height: 44px; padding: 0 0.25rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; }
.wx-opt { display: flex; width: 100%; align-items: center; gap: 0.625rem; min-height: 48px; padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; background: #fff; font-size: 0.875rem; }
.wx-opt:disabled { opacity: 0.6; }
.wx-note { padding: 0.5rem 0.75rem; border-radius: 12px; background: #fff; }
.wx-more { padding-top: 0.75rem; border-top: 1px solid var(--ds-line); }
.wx-choice { display: flex; gap: 0.625rem; align-items: flex-start; min-height: 48px; padding: 0.625rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; background: #fff; font-size: 0.875rem; cursor: pointer; }
.wx-choice:has(input:checked) { border: 2px solid var(--theme-accent, var(--ds-primary)); }
.wx-choice input { margin-top: 0.2rem; width: 1.125rem; height: 1.125rem; accent-color: var(--theme-accent, var(--ds-primary)); }
button:focus-visible, .wx-choice:focus-within { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
