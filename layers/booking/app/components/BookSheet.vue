<script setup lang="ts">
/**
 * Book (#311, canvas "Book · contact and terms, then pay"): the sheet over
 * the planner. What you're booking and what's paid when (from the quote
 * engine), your name and a phone or email, the terms in one line, then one
 * button that holds the places (POST /api/bookings) and opens Paystack
 * (POST /api/bookings/:code/pay). Nothing here sets an amount (D39, D72);
 * the server says if the price changed, and only the server marks anything
 * paid. The phone keeps one key per submission (keyFor) and sends it again
 * on a retry, so a second tap or no signal never books twice (D69); a key
 * whose booking has ended is replaced (D396).
 * An offer code (#384, D100, D112) prices the day again through the quote
 * engine, with the code; the sheet then shows the day, the code's amount off
 * and the total, and the booking carries the code and where the guest came
 * from (useCameFrom). A separate box, unticked, asks about offers on WhatsApp
 * (#1331, D542): booking is the same either way. Loaded only when Book is tapped. docs/code/34-bookings.md, "Guest screens".
 */
import { forgetCompanyLink } from '../../shared/utils/companyLink'
import { AGREE_TERMS, OFFERS_AT_BOOKING } from '../../../themes/shared/utils/wording'
import { isQuiet } from '../../../themes/shared/utils/occasions'
/** The hold and the terms' version from System → Bookings (#657) */
const bookingWords = useBookingWords()
interface SheetQuote {
  /** The host prices the day first: booking sends a request (#674) */
  hostPrices?: boolean
  /** The largest group its host takes without pricing it first */
  quoteAboveGuests?: number
  guests?: number
  totalPesewas: number | null
  pricedTotalPesewas: number
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  policy?: { depositPercent: number, refundTiers?: Array<{ minDaysBefore: number, refundPercent: number }>, cancellation?: string | null } | null
  /** Stops with their own cancellation terms (D62, #273) */
  ownTerms?: Array<{ product: string, label: string, refundTiers: Array<{ minDaysBefore: number, refundPercent: number }> }>
  /** Taken off by an offer code (D100) */
  discountPesewas?: number
  /** What the quote engine said about the code sent with it */
  promo?: Promo | null
  /** The taxes in the total, as guests may see them (#549, D215) */
  taxes?: { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean } | null
}
type Promo = { code: string, applied: true, label: string, discountPesewas: number, left: number | null, /** What we ask a founding guest in return (#65) */ asks?: string }
  | { code: string, applied: false, reason?: string, message: string | null }
interface BookingAnswer {
  code: string
  token: string
  status: string
  totalPesewas: number | null
  depositPesewas: number | null
  priceChanged?: boolean
  promo?: { code: string, applied: boolean, message: string | null } | null
}

const props = defineProps<{
  /** The quote request as the planner sends it: theme, date, guests, nights?, stops */
  request: Record<string, unknown>
  /** Departures picked, where a stop runs more than once a day */
  times: Record<string, string>
  title: string
  when: string
  lines: Array<{ time: string, label: string, partner: string | null, day: string | null }>
  quote: SheetQuote
  /** Signed in as a sys-admin before booking opens to guests (D69) */
  staff?: boolean
  /** Booking a shared plan (#101, D177): its code. The server books the group's saved plan, and the organiser goes back to the group page to choose how the group pays; a surprise plan's booking tells partners so (#134, D180) */
  group?: string | null
}>()
/** `stale`: a booking was refused, so what's free may have changed since the plan was priced (#734) */
const emit = defineEmits<{ close: [stale: boolean] }>()

const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => {
  dialog.value?.showModal()
  nameInput.value?.focus()
})
function close() {
  dialog.value?.close()
  emit('close', state.value === 'refused')
}

const name = ref('')
const phone = ref('')
const email = ref('')
const agreed = ref(false)
/** Offers on WhatsApp (#1331): unticked, and never needed to book */
const offers = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)
const problem = ref<string | null>(null)
const state = ref<'form' | 'sending' | 'paying' | 'changed' | 'offline' | 'refused'>('form')
const answer = ref<BookingAnswer | null>(null)

// The quote this sheet shows: the planner's, or priced again with an offer code
const q = ref<SheetQuote>(props.quote)
const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const due = computed(() => q.value.balanceDueDate ? formatDate(new Date(`${q.value.balanceDueDate}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : null)
// An occasion with no scale of its own is sold under the launch terms (#659), which the booking keeps
const terms = computed(() => q.value.policy?.cancellation ?? termsLine(q.value.policy?.refundTiers?.length ? q.value.policy.refundTiers : bookingWords.value.launchTerms))
/** Every stop has its price, and the server would hold it: anything else is a request the host prices first (the same rule submit holds places by) */
const priced = computed(() => q.value.totalPesewas != null && !q.value.hostPrices)
/** Why a day with every price is still a request: the group is over its host's own size, or the occasion always is */
const askWhy = computed(() => (q.value.guests ?? 0) > (q.value.quoteAboveGuests ?? Infinity) ? `Groups over ${q.value.quoteAboveGuests} are priced by your host first, so this is a request` : 'Your host prices this day first, so this is a request')
const seller = useRuntimeConfig().public.sellerName as string
const deposit = computed(() => q.value.depositPesewas ?? q.value.totalPesewas)
const payNowLabel = computed(() => !q.value.balancePesewas ? 'Pay now, in full' : `Pay now (${q.value.policy?.depositPercent ?? 0}%)`)
const button = computed(() => priced.value ? `Hold my places and pay ${cedis(deposit.value)}` : 'Send my request')

const KEY_STORE = 'senchi:booking-key'
const readKey = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY_STORE) ?? 'null') as { sig: string, key: string } | null
  }
  catch {
    return null
  }
}
const writeKey = (k: { sig: string, key: string }) => {
  try {
    localStorage.setItem(KEY_STORE, JSON.stringify(k))
  }
  catch { /* private mode: the key lives for this sheet only */ }
}
let sheetKey: { sig: string, key: string } | null = null

/**
 * Offer code (#384, D112). The code the guest applied is kept for this tab (sessionStorage,
 * per occasion), so closing the sheet or reloading keeps it and a retry after a reload sends the
 * same booking; it is priced again each time the sheet opens, never trusted from before.
 */
const CODE_KEY = 'senchi:offer-code'
const theme = String(props.request.theme ?? '')
/** Nobody is asked about offers as they book a funeral weekend */
const asksOffers = !isQuiet(theme)
function readKept(): string {
  try {
    const k = JSON.parse(sessionStorage.getItem(CODE_KEY) ?? 'null') as { theme?: string, code?: string } | null
    return k?.theme === theme ? normaliseCode(k.code) : ''
  }
  catch {
    return ''
  }
}
function keep(code: string) {
  try {
    if (code) sessionStorage.setItem(CODE_KEY, JSON.stringify({ theme, code }))
    else sessionStorage.removeItem(CODE_KEY)
  }
  catch { /* storage blocked: the code lasts while the sheet is open */ }
}
const applied = computed(() => q.value.promo?.applied ? q.value.promo : null)
const codeOpen = ref(false)
const codeText = ref('')
const codeBusy = ref(false)
const codeNote = ref<string | null>(null)
/** What the status line says: the code applied, or that it was taken off */
const codeSaid = ref('')
const codeInput = ref<HTMLInputElement | null>(null)
const removeBtn = ref<HTMLButtonElement | null>(null)
const openBtn = ref<HTMLButtonElement | null>(null)
/** A partner's or affiliate's link that brought the guest (#62, D171): the server decides whether it takes money off */
const linkRef = import.meta.client ? cameFromRef(cameFromNow()) : null
/** A company's link that ended while the sheet was open (#585, D256): the rest is priced and booked as anyone's */
const companyEnded = ref(false)
const request = computed(() => {
  if (!companyEnded.value) return props.request
  const { company: _c, ...rest } = props.request as Record<string, unknown>
  return rest
})
async function priceWith(code: string | null): Promise<SheetQuote | null> {
  try {
    // Pricing never needs the flights (#540): they go only with the booking
    return await $fetch<SheetQuote>('/api/plan/quote', { method: 'POST', body: { ...withoutFlights(request.value), ...(code ? { code } : linkRef ? { ref: linkRef } : {}) } })
  }
  catch {
    return null
  }
}
async function applyCode(code = normaliseCode(codeText.value)) {
  codeNote.value = null
  codeSaid.value = ''
  // A gift card (#62, D170): kept for this tab and put in the booking page's card field, where it pays
  const card = looksLikeGiftCard(codeText.value) || /^SNX[0-9A-Z]{12}$/.test(code) ? normaliseGiftCode(codeText.value) : null
  if (card || looksLikeGiftCard(codeText.value)) {
    if (!card) {
      codeNote.value = 'A gift card code looks like SNX-7K2Q-M4PA-9XRT.'
      return
    }
    try { sessionStorage.setItem('senchi:gift-card', card) }
    catch { /* storage blocked: the guest types it on the booking page */ }
    codeNote.value = `Gift card ${card.slice(0, 4)}…${card.slice(-4)} noted: book, and it's ready to pay on your booking page.`
    return
  }
  if (!code) {
    codeNote.value = 'Codes are letters and numbers, like LAUNCH.'
    return
  }
  codeBusy.value = true
  const next = await priceWith(code)
  codeBusy.value = false
  if (!next) {
    codeOpen.value = true
    codeText.value = code
    codeNote.value = 'I couldn\'t check that code just now. Try again in a moment.'
    return
  }
  if (next.promo?.applied) {
    q.value = next
    keep(code)
    codeOpen.value = false
    codeSaid.value = `${code} takes ${cedis(next.promo.discountPesewas)} off.`
    nextTick(() => removeBtn.value?.focus())
    return
  }
  // Not this one: the day is priced without it, and the reason shows under the box
  keep('')
  q.value = next
  codeOpen.value = true
  codeText.value = code
  codeNote.value = next.promo?.message ?? 'That code doesn\'t change this day.'
}
async function removeCode() {
  codeBusy.value = true
  const next = await priceWith(null)
  codeBusy.value = false
  if (!next) {
    codeNote.value = 'I couldn\'t take the code off just now. Try again in a moment.'
    return
  }
  keep('')
  q.value = next
  codeNote.value = null
  codeSaid.value = 'The code is off.'
  nextTick(() => openBtn.value?.focus())
}
function openCode() {
  codeOpen.value = true
  nextTick(() => codeInput.value?.focus())
}
// A code kept from before is priced again as the sheet opens; Book waits for it (codeBusy)
onMounted(async () => {
  const k = readKept()
  if (k && priced.value) applyCode(k)
  // Arrived by an affiliate's link: price it with the link, so the total shown is the one booked
  else if (linkRef && priced.value) {
    codeBusy.value = true
    const next = await priceWith(null)
    codeBusy.value = false
    if (next?.promo?.applied) q.value = next
  }
})

const bookingLink = (a: BookingAnswer) => `/booking/${a.code}?token=${encodeURIComponent(a.token)}`

/**
 * A booking whose time ran out while its payment was on its way (#958, D396): the server asks Paystack, and money that
 * got there brings the booking back, so the guest isn't sold the same day twice. Up to 6 seconds, only when a checkout was opened.
 */
async function asItStands(a: BookingAnswer): Promise<BookingAnswer> {
  if (a.status !== 'expired') return a
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise(r => setTimeout(r, 2_000))
    const v = await $fetch<{ status: string, payments: Array<{ status: string }> }>(`/api/bookings/${a.code}`, { query: { token: a.token, check: '1' } })
    if (!BOOKING_ENDED.has(v.status)) return { ...a, status: v.status }
    if (!v.payments.some(p => p.status === 'initialized')) break
  }
  return a
}

async function submit() {
  problem.value = contactProblem({ name: name.value, phone: phone.value, email: email.value })
  if (!problem.value && !agreed.value) problem.value = 'Tick the box to agree to the booking terms.'
  if (problem.value) return
  const trip = {
    ...request.value,
    ...(Object.keys(props.times).length ? { times: props.times } : {}),
    contact: { name: name.value.trim(), ...(phone.value.trim() ? { phone: phone.value.trim() } : {}), ...(email.value.trim() ? { email: email.value.trim() } : {}) },
    acceptTerms: true as const,
    termsVersion: bookingWords.value.termsVersion,
    ...(q.value.totalPesewas != null ? { expectedTotalPesewas: q.value.totalPesewas } : {}),
    ...(applied.value?.code ? { code: applied.value.code } : linkRef ? { ref: linkRef } : {})
  }
  // Where the guest came from, and the box for offers as it is now: never part of what makes a retry the same booking
  const attribution = cameFromNow()
  const offersSaid = asksOffers ? { agreed: offers.value, words: OFFERS_AT_BOOKING } : undefined
  // The same submission keeps its key, here and after a reload; anything changed gets a new one. The phone's own copy
  // comes first: another tab may have booked this trip anew since this sheet last sent it (#958)
  const sig = submissionSig(trip)
  const kept = readKey()
  sheetKey = keyFor(kept?.sig === sig ? kept : sheetKey, sig, () => crypto.randomUUID())
  writeKey(sheetKey)
  // No signal (#52): say so at once rather than wait for the request to fail
  if (!navigator.onLine) {
    state.value = 'offline'
    return
  }
  state.value = 'sending'
  try {
    const groupToken = props.group ? readGroupToken(props.group) : null
    const send = (idempotencyKey: string) => $fetch<BookingAnswer>('/api/bookings', { method: 'POST', headers: groupToken ? { [GROUP_MEMBER_HEADER]: groupToken } : {}, body: { ...trip, ...(offersSaid ? { offers: offersSaid } : {}), ...(attribution ? { attribution } : {}), ...(props.group ? { group: props.group } : {}), idempotencyKey } })
    let a = await asItStands(await send(sheetKey.key))
    // The kept key's booking has ended (its time to pay ran out, or it was cancelled), so this is a new one (#958, D396).
    // The new key is kept before it goes: no signal from here on still books once
    if (BOOKING_ENDED.has(a.status)) {
      sheetKey = keyAfterEnded(sheetKey, readKey(), () => crypto.randomUUID())
      writeKey(sheetKey)
      a = await send(sheetKey.key)
    }
    answer.value = a
    // Booked: the code went with this booking, so the next one starts without it
    keep('')
    try {
      localStorage.setItem('senchi:last-booking', JSON.stringify({ code: a.code, token: a.token }))
    }
    catch { /* the booking page's own link still works */ }
    // Only a held booking has places and something to pay (#674): a request goes to its page, which says the host prices it
    if (a.priceChanged && a.status === 'awaiting_payment') {
      state.value = 'changed'
      return
    }
    await go(a)
  }
  catch (e) {
    const err = e as { statusCode?: number, status?: number, data?: { statusMessage?: string, data?: { full?: string[], promo?: string, code?: string } } }
    const code = err.statusCode ?? err.status
    if (!code) {
      state.value = 'offline'
      return
    }
    // The company's link ended in between (#585, D256): forget it, price the day at the usual prices, say so, and let them book again
    if (code === 410 && (err.data?.data as { companyLink?: string } | undefined)?.companyLink === 'ended') {
      forgetCompanyLink()
      companyEnded.value = true
      q.value = (await priceWith(null)) ?? props.quote
      state.value = 'form'
      problem.value = `Your company's booking link has ended, so this is priced at the usual prices now: ${cedis(q.value.totalPesewas)}. Check it and book again.`
      return
    }
    // The code was used up or switched off in between (D100): price the day without it, say so, and let them book again
    if (code === 409 && err.data?.data?.promo) {
      keep('')
      // The planner's own quote never has a code, so it stands in if pricing again fails
      q.value = (await priceWith(null)) ?? props.quote
      state.value = 'form'
      problem.value = err.data.statusMessage ?? 'That code can\'t be used now. The price is without it.'
      return
    }
    state.value = 'refused'
    // A shared plan already booked (#101): say so, with its code
    problem.value = code === 409 && !err.data?.data?.code
      ? 'Part of your day just filled up or closed on that date. Change it on your day and try again.'
      : err.data?.statusMessage ?? 'I couldn\'t book that just now. Try again in a minute.'
  }
}

/**
 * Awaiting payment: straight to Paystack. A request, or anything else: the booking page says what's next.
 * A full page load, not an in-app move, so the app's worker keeps the trip hub for no signal (#52).
 */
const openHub = (a: BookingAnswer) => window.location.assign(bookingLink(a))
async function go(a: BookingAnswer) {
  // A shared plan: the group page, where the organiser pays it all or splits it (#101)
  if (props.group) return window.location.assign(`/g/${props.group}`)
  if (a.status !== 'awaiting_payment') return openHub(a)
  state.value = 'paying'
  try {
    const pay = await $fetch<{ authorizationUrl: string }>(`/api/bookings/${a.code}/pay`, { method: 'POST', body: { token: a.token } })
    window.location.assign(pay.authorizationUrl)
  }
  catch {
    // The booking page shows the hold and its own Pay button
    openHub(a)
  }
}
</script>

<template>
  <dialog ref="dialog" class="book" aria-labelledby="book-h" @close="emit('close', state === 'refused')" @click.self="close">
    <div class="book-body">
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-sm text-ds-ink-muted">Book</p>
          <h2 id="book-h" class="font-heading text-2xl font-extrabold leading-tight">{{ title }}</h2>
        </div>
        <button type="button" class="close" @click="close">Close</button>
      </div>

      <div class="summary mt-4">
        <p class="font-extrabold">{{ when }}</p>
        <ul class="mt-2.5 space-y-1.5 text-sm">
          <li v-for="(l, i) in lines" :key="i" class="flex gap-3">
            <b class="w-11 shrink-0 tabular-nums">{{ l.time }}</b>
            <span>{{ l.label }}<span v-if="l.partner" class="text-ds-ink-muted"> · {{ l.partner }}</span><span v-if="l.day" class="block text-[0.8125rem] text-ds-ink-muted">{{ l.day }}</span></span>
          </li>
        </ul>
        <hr class="my-3 border-black/10">
        <template v-if="priced">
          <template v-if="applied">
            <p class="row"><span>{{ request.nights ? 'Your trip' : 'Your day' }}</span><span>{{ cedis(q.pricedTotalPesewas) }}</span></p>
            <p class="row mt-1"><span>{{ applied.code }} · {{ applied.label }}</span><span>−{{ cedis(applied.discountPesewas) }}</span></p>
          </template>
          <p class="row" :class="{ 'mt-1': applied }"><span>Total</span><b>{{ cedis(q.totalPesewas) }}</b></p>
          <TaxLines :taxes="q.taxes" class="mt-0.5" />
          <p class="row mt-1"><span>{{ payNowLabel }}</span><b>{{ cedis(deposit) }}</b></p>
          <p v-if="q.balancePesewas && due" class="row mt-1 text-ds-ink-muted"><span>The rest, by {{ due }}</span><span>{{ cedis(q.balancePesewas) }}</span></p>
        </template>
        <p v-else-if="q.totalPesewas != null" class="text-sm" data-host-prices>{{ askWhy }}: nothing is held or paid until you agree. At the usual prices it comes to {{ cedis(q.totalPesewas) }}.</p>
        <p v-else class="text-sm">Some of this still needs a price, so this is a request: your host prices it and nothing is paid until you agree. {{ q.pricedTotalPesewas ? `${cedis(q.pricedTotalPesewas)} is priced so far.` : '' }}</p>
      </div>

      <!-- Offer code (#384): its own small form, so Enter here never books -->
      <div v-if="priced && state !== 'changed'" class="mt-3">
        <!-- Always in the page, so screen readers hear the code go on and off -->
        <p class="sr-only" role="status">{{ codeSaid }}</p>
        <template v-if="applied">
          <p class="code-ok">
            <span><b>{{ applied.code || applied.label }}</b> takes {{ cedis(applied.discountPesewas) }} off.{{ applied.left == null ? '' : applied.left === 1 ? ' The last one at this price.' : ` ${applied.left} left at this price.` }}</span>
            <button v-if="applied.code" ref="removeBtn" type="button" class="link" :disabled="codeBusy" @click="removeCode">Remove</button>
          </p>
          <p v-if="applied.asks" class="mt-1.5 text-sm">In return: {{ applied.asks }}</p>
          <p v-if="codeNote" class="mt-1.5 text-sm" role="alert">{{ codeNote }}</p>
        </template>
        <button v-else-if="!codeOpen" ref="openBtn" type="button" class="link" @click="openCode">Have an offer code?</button>
        <form v-else class="code" novalidate @submit.prevent="applyCode()">
          <label for="offer-code" class="text-sm font-bold">Offer code</label>
          <div class="mt-1.5 flex gap-2">
            <input id="offer-code" ref="codeInput" v-model="codeText" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" :aria-invalid="codeNote ? 'true' : undefined" :aria-describedby="codeNote ? 'offer-code-note' : undefined">
            <button type="submit" class="btn is-quiet shrink-0 px-5" :disabled="codeBusy">{{ codeBusy ? 'Checking…' : 'Apply' }}</button>
          </div>
          <p v-if="codeNote" id="offer-code-note" class="mt-1.5 text-sm" role="alert">{{ codeNote }}</p>
        </form>
      </div>

      <template v-if="state === 'changed' && answer">
        <div class="notice mt-5" role="alert">
          <p class="font-extrabold text-ds-warning">The price changed</p>
          <p class="mt-1 text-sm">It's {{ cedis(answer.totalPesewas) }} now, not {{ cedis(q.totalPesewas) }}: <template v-if="answer.promo && !answer.promo.applied">the code {{ answer.promo.code }} can't be used now.</template><template v-else>a rate changed since you looked.</template> Your places are held at the new price.</p>
          <div class="mt-3 grid grid-cols-2 gap-2">
            <button type="button" class="btn is-quiet" @click="close">Back to my day</button>
            <button type="button" class="btn is-main" @click="go(answer)">Pay {{ cedis(answer.depositPesewas ?? answer.totalPesewas) }}</button>
          </div>
        </div>
      </template>

      <form v-else class="mt-5" novalidate @submit.prevent="submit">
        <h3 class="text-lg font-extrabold">Who's booking?</h3>
        <p class="mt-0.5 text-[0.8125rem] text-ds-ink-muted">For messages about this booking. Only your host and I see it.</p>
        <div class="mt-3 space-y-3">
          <label class="field">Your name<input ref="nameInput" v-model="name" type="text" autocomplete="name" maxlength="80" required></label>
          <label class="field">Phone (WhatsApp)<input v-model="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" placeholder="024 123 4567"></label>
          <label class="field">Or email<input v-model="email" type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="you@example.com"></label>
        </div>
        <label class="agree mt-4">
          <input v-model="agreed" type="checkbox">
          <span>{{ AGREE_TERMS }}<template v-if="terms">: {{ terms }}</template></span>
        </label>
        <ul v-if="q.ownTerms?.length" class="mt-2 space-y-1 pl-8 text-sm">
          <li v-for="o in q.ownTerms" :key="o.product">{{ o.label }} has its own terms: {{ termsLine(o.refundTiers) }}</li>
        </ul>
        <p class="mt-2.5 text-[0.8125rem] text-ds-ink-muted">Sold by {{ seller }}; each partner runs their part.</p>
        <!-- Offers (#1331): its own box, apart from the terms, and empty until the guest ticks it -->
        <div v-if="asksOffers" class="mt-4 border-t border-ds-line pt-4">
          <label class="agree">
            <input v-model="offers" type="checkbox">
            <span>{{ OFFERS_AT_BOOKING }}</span>
          </label>
          <!-- Always in the page, so screen readers hear it come -->
          <p class="pl-8 text-[0.8125rem]" role="status"><span v-if="offers && !phone.trim()" class="mt-1 block">Add your WhatsApp number above, or I have nowhere to send them.</span></p>
          <p class="mt-2 pl-8 text-[0.8125rem] text-ds-ink-muted">What I keep is in the <a href="/privacy" target="_blank" class="font-semibold underline underline-offset-2">privacy notice</a>.</p>
        </div>
        <p v-if="problem" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
        <p v-if="state === 'offline'" class="mt-3 text-sm" role="alert">No signal, so nothing was booked or paid. <b>Try again</b> sends the same booking, so you can't book twice.</p>
        <p v-if="staff" class="mt-3 rounded-ds-m bg-ds-surface-muted p-2.5 text-[0.8125rem]">Staff test: booking isn't open to guests yet. You can book because you're signed in as a sys-admin.</p>
        <button type="submit" class="btn is-main mt-4 w-full" :disabled="state === 'sending' || state === 'paying' || codeBusy">
          {{ state === 'sending' ? (priced ? 'Holding your places…' : 'Sending your request…') : state === 'paying' ? 'Opening Paystack…' : state === 'offline' ? 'Try again' : button }}
        </button>
        <p v-if="priced" class="mt-2 text-center text-[0.8125rem] text-ds-ink-muted">Mobile money or card, on Paystack. {{ group ? 'I hold your places while you choose how the group pays.' : `I hold your places for ${bookingWords.holdMinutes} minutes.` }}</p>
      </form>
    </div>
  </dialog>
</template>

<style scoped>
.book { width: 100%; max-width: 36rem; max-height: 92dvh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: var(--ds-surface-raised); color: var(--ds-ink); }
.book::backdrop { background: rgb(34 34 34 / 0.4); }
.book[open] { animation: rise 220ms ease-out; }
.book-body { max-height: 92dvh; overflow-y: auto; padding: 1.25rem 1rem calc(1.5rem + env(safe-area-inset-bottom)); }
@media (min-width: 640px) { .book { margin: auto; border-radius: 24px; } }
.close { flex: none; padding: 0.375rem 0.875rem; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.875rem; font-weight: 700; }
.summary { padding: 1rem; border-radius: var(--ds-radius-l); background: var(--theme-tint, var(--ds-surface-tint)); }
.row { display: flex; justify-content: space-between; gap: 0.75rem; font-size: 0.875rem; }
.field { display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.875rem; font-weight: 700; }
.field input { height: 3rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1rem; font-weight: 400; color: var(--ds-ink); }
.field input:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.agree { display: flex; align-items: flex-start; gap: 0.625rem; font-size: 0.875rem; }
.agree input { width: 1.375rem; height: 1.375rem; margin: 0; flex: none; accent-color: var(--theme-accent); }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; }
.btn.is-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.btn.is-main:disabled { opacity: 0.7; }
.btn.is-quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.875rem; }
.link { padding: 0.25rem 0; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; color: var(--ds-ink); }
.code input { flex: 1; min-width: 0; height: 3rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ds-ink); }
.code input:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.code input[aria-invalid='true'] { border-color: var(--ds-danger); }
.code-ok { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.625rem 0.875rem; border-radius: var(--ds-radius-m); background: var(--ds-surface-tint); font-size: 0.875rem; }
.notice { padding: 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
@keyframes rise { from { transform: translateY(24px); opacity: 0.6; } }
@media (prefers-reduced-motion: reduce) { .book[open] { animation: none; } }
</style>
