<script setup lang="ts">
/**
 * Book (#311, canvas "Book · contact and terms, then pay"): the sheet over
 * the planner. What you're booking and what's paid when (from the quote
 * engine), your name and a phone or email, the terms in one line, then one
 * button that holds the places (POST /api/bookings) and opens Paystack
 * (POST /api/bookings/:code/pay). Nothing here sets an amount (D39, D72);
 * the server says if the price changed, and only the server marks anything
 * paid. The phone keeps one key per submission (keyFor) and sends it again
 * on a retry, so a second tap or no signal never books twice (D69).
 * Loaded only when Book is tapped. docs/code/34-bookings.md, "Guest screens".
 */
interface SheetQuote {
  totalPesewas: number | null
  pricedTotalPesewas: number
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  policy?: { depositPercent: number, refundTiers?: Array<{ minDaysBefore: number, refundPercent: number }>, cancellation?: string | null } | null
  /** Stops with their own cancellation terms (D62, #273) */
  ownTerms?: Array<{ product: string, label: string, refundTiers: Array<{ minDaysBefore: number, refundPercent: number }> }>
}
interface BookingAnswer {
  code: string
  token: string
  status: string
  totalPesewas: number | null
  depositPesewas: number | null
  priceChanged?: boolean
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
}>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => {
  dialog.value?.showModal()
  nameInput.value?.focus()
})
function close() {
  dialog.value?.close()
  emit('close')
}

const name = ref('')
const phone = ref('')
const email = ref('')
const agreed = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)
const problem = ref<string | null>(null)
const state = ref<'form' | 'sending' | 'paying' | 'changed' | 'offline' | 'refused'>('form')
const answer = ref<BookingAnswer | null>(null)

const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const due = computed(() => props.quote.balanceDueDate ? formatDate(new Date(`${props.quote.balanceDueDate}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : null)
const terms = computed(() => props.quote.policy?.cancellation ?? termsLine(props.quote.policy?.refundTiers))
const priced = computed(() => props.quote.totalPesewas != null)
const seller = useRuntimeConfig().public.sellerName as string
const deposit = computed(() => props.quote.depositPesewas ?? props.quote.totalPesewas)
const payNowLabel = computed(() => !props.quote.balancePesewas ? 'Pay now, in full' : `Pay now (${props.quote.policy?.depositPercent ?? 0}%)`)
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

const bookingLink = (a: BookingAnswer) => `/booking/${a.code}?token=${encodeURIComponent(a.token)}`

async function submit() {
  problem.value = contactProblem({ name: name.value, phone: phone.value, email: email.value })
  if (!problem.value && !agreed.value) problem.value = 'Tick the box to agree to the booking terms.'
  if (problem.value) return
  const trip = {
    ...props.request,
    ...(Object.keys(props.times).length ? { times: props.times } : {}),
    contact: { name: name.value.trim(), ...(phone.value.trim() ? { phone: phone.value.trim() } : {}), ...(email.value.trim() ? { email: email.value.trim() } : {}) },
    acceptTerms: true as const,
    ...(props.quote.totalPesewas != null ? { expectedTotalPesewas: props.quote.totalPesewas } : {})
  }
  // The same submission keeps its key, here and after a reload; anything changed gets a new one
  sheetKey = keyFor(sheetKey ?? readKey(), submissionSig(trip), () => crypto.randomUUID())
  writeKey(sheetKey)
  // No signal (#52): say so at once rather than wait for the request to fail
  if (!navigator.onLine) {
    state.value = 'offline'
    return
  }
  state.value = 'sending'
  try {
    const a = await $fetch<BookingAnswer>('/api/bookings', { method: 'POST', body: { ...trip, idempotencyKey: sheetKey.key } })
    answer.value = a
    try {
      localStorage.setItem('senchi:last-booking', JSON.stringify({ code: a.code, token: a.token }))
    }
    catch { /* the booking page's own link still works */ }
    if (a.priceChanged) {
      state.value = 'changed'
      return
    }
    await go(a)
  }
  catch (e) {
    const err = e as { statusCode?: number, status?: number, data?: { statusMessage?: string, data?: { full?: string[] } } }
    const code = err.statusCode ?? err.status
    if (!code) {
      state.value = 'offline'
      return
    }
    state.value = 'refused'
    problem.value = code === 409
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
  <dialog ref="dialog" class="book" aria-labelledby="book-h" @close="emit('close')" @click.self="close">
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
          <p class="row"><span>Total</span><b>{{ cedis(quote.totalPesewas) }}</b></p>
          <p class="row mt-1"><span>{{ payNowLabel }}</span><b>{{ cedis(deposit) }}</b></p>
          <p v-if="quote.balancePesewas && due" class="row mt-1 text-ds-ink-muted"><span>The rest, by {{ due }}</span><span>{{ cedis(quote.balancePesewas) }}</span></p>
        </template>
        <p v-else class="text-sm">Some of this still needs a price, so this is a request: your host prices it and nothing is paid until you agree. {{ quote.pricedTotalPesewas ? `${cedis(quote.pricedTotalPesewas)} is priced so far.` : '' }}</p>
      </div>

      <template v-if="state === 'changed' && answer">
        <div class="notice mt-5" role="alert">
          <p class="font-extrabold text-ds-warning">The price changed</p>
          <p class="mt-1 text-sm">It's {{ cedis(answer.totalPesewas) }} now, not {{ cedis(quote.totalPesewas) }}: a rate changed since you looked. Your places are held at the new price.</p>
          <div class="mt-3 grid grid-cols-2 gap-2">
            <button type="button" class="btn is-quiet" @click="close">Back to my day</button>
            <button type="button" class="btn is-main" @click="go(answer)">Pay {{ cedis(answer.depositPesewas ?? answer.totalPesewas) }}</button>
          </div>
        </div>
      </template>

      <form v-else class="mt-5" novalidate @submit.prevent="submit">
        <h3 class="text-lg font-extrabold">Who's booking?</h3>
        <p class="mt-0.5 text-[0.8125rem] text-ds-ink-muted">For your confirmation. Only your host and I see it.</p>
        <div class="mt-3 space-y-3">
          <label class="field">Your name<input ref="nameInput" v-model="name" type="text" autocomplete="name" maxlength="80" required></label>
          <label class="field">Phone (WhatsApp)<input v-model="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="24" placeholder="024 123 4567"></label>
          <label class="field">Or email<input v-model="email" type="email" inputmode="email" autocomplete="email" maxlength="254" placeholder="you@example.com"></label>
        </div>
        <label class="agree mt-4">
          <input v-model="agreed" type="checkbox">
          <span>I agree to the booking terms<template v-if="terms">: {{ terms }}</template></span>
        </label>
        <ul v-if="quote.ownTerms?.length" class="mt-2 space-y-1 pl-8 text-sm">
          <li v-for="o in quote.ownTerms" :key="o.product">{{ o.label }} has its own terms: {{ termsLine(o.refundTiers) }}</li>
        </ul>
        <p class="mt-2.5 text-[0.8125rem] text-ds-ink-muted">Sold by {{ seller }}; each partner runs their part.</p>
        <p v-if="problem" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ problem }}</p>
        <p v-if="state === 'offline'" class="mt-3 text-sm" role="alert">No signal, so nothing was booked or paid. <b>Try again</b> sends the same booking, so you can't book twice.</p>
        <p v-if="staff" class="mt-3 rounded-ds-m bg-ds-surface-muted p-2.5 text-[0.8125rem]">Staff test: booking isn't open to guests yet. You can book because you're signed in as a sys-admin.</p>
        <button type="submit" class="btn is-main mt-4 w-full" :disabled="state === 'sending' || state === 'paying'">
          {{ state === 'sending' ? 'Holding your places…' : state === 'paying' ? 'Opening Paystack…' : state === 'offline' ? 'Try again' : button }}
        </button>
        <p v-if="priced" class="mt-2 text-center text-[0.8125rem] text-ds-ink-muted">Mobile money or card, on Paystack. I hold your places for 15 minutes.</p>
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
.notice { padding: 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
@keyframes rise { from { transform: translateY(24px); opacity: 0.6; } }
@media (prefers-reduced-motion: reduce) { .book[open] { animation: none; } }
</style>
