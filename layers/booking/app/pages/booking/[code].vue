<script setup lang="ts">
/**
 * The guest's booking (#311, canvas "Your booking"): /booking/<code>?token=…,
 * the page Paystack sends the guest back to (D72). It reads the booking with
 * its signed link (GET /api/bookings/:code, D69) and says where it stands in
 * words: places held with a countdown, "Checking your payment…" while the
 * server asks Paystack (check=1), booked, paid, or let go. It never decides
 * anything itself: Pay asks the server for a checkout, and only the server
 * marks anything paid. No contact details are shown or kept here.
 * docs/code/34-bookings.md, "Guest screens".
 */
definePageMeta({ layout: 'guest', auth: false })

interface View {
  code: string
  status: string
  theme: string
  date: string
  nights: number | null
  guests: number
  totalPesewas: number | null
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  holdExpiresAt: string | null
  policy: { name: string, refundTiers: Array<{ minDaysBefore: number, refundPercent: number }>, summary: string | null } | null
  lines: Array<{ product: string, label: string, day: number, date: string, startTime: string | null, units: number | null, unitLabel: string | null, amountPesewas: number | null, status: string }>
  paidPesewas: number
  refundedPesewas: number
  netPesewas: number
  payments: Array<{ reference: string, purpose: string, amountPesewas: number, status: string }>
  /** A quote's last day to pay, and the host's note (#39) */
  quoteValidUntil?: string | null
  quoteNote?: string | null
}

const route = useRoute()
const code = String(route.params.code ?? '').toUpperCase()
const token = typeof route.query.token === 'string' ? route.query.token : ''
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const seller = useRuntimeConfig().public.sellerName as string

const { data: view, error, refresh } = await useFetch<View>(`/api/bookings/${code}`, { query: { token }, key: `booking-${code}` })
if (error.value || !view.value) throw createError({ statusCode: 404, statusMessage: 'Booking not found', fatal: true })
const v = computed(() => view.value!)

// The occasion's look, from the cached list
const { data: themes } = await useFetch<Array<{ slug: string, name: string, tokens: ThemeTokens }>>('/api/themes', { default: () => [], key: 'themes-list' })
const occasion = computed(() => themes.value.find(t => t.slug === v.value.theme) ?? null)
useThemeSkin(computed(() => occasion.value ? { slug: occasion.value.slug, tokens: occasion.value.tokens } : null))

const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const day = (iso: string, long = false) => formatDate(new Date(`${iso}T00:00:00Z`), long ? { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' } : { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const words = computed(() => statusWords(v.value.status, { paidAny: v.value.paidPesewas > 0, balancePesewas: v.value.balancePesewas }))
const left = computed(() => v.value.totalPesewas == null ? null : Math.max(v.value.totalPesewas - v.value.netPesewas, 0))
/** What Pay asks for now: the deposit while places are held, else what's left */
const payAmount = computed(() => FIRST_PAYMENT.has(v.value.status) ? (v.value.depositPesewas ?? v.value.totalPesewas) : left.value)
const checking = computed(() => v.value.status === 'awaiting_payment' && v.value.payments.some(p => p.status === 'initialized'))
const terms = computed(() => termsLine(v.value.policy?.refundTiers))
const timed = computed(() => v.value.lines.some(l => l.startTime))
const LINE: Record<string, string> = { quoted: 'Priced', held: 'Held', accepted: 'Booked', requested: 'Partner confirms', to_price: 'To price', declined: 'Not available', cancelled: 'Cancelled' }

/* The hold's countdown, ticking once a second while places are held */
const now = ref(Date.now())
const countdown = computed(() => holdLeft(v.value.holdExpiresAt, now.value))

/*
 * Keep checking while money or a partner may move it: every 4 seconds for two
 * minutes after coming back from Paystack (asking the server to verify, check=1),
 * then every 20 seconds. Stops when the status no longer needs watching.
 */
let tick: ReturnType<typeof setInterval> | undefined
let poll: ReturnType<typeof setTimeout> | undefined
const started = Date.now()
async function check() {
  if (!WATCHED.has(v.value.status)) return
  try {
    view.value = await $fetch<View>(`/api/bookings/${code}`, { query: { token, check: '1' } })
  }
  catch { /* no signal: try again next round */ }
  poll = setTimeout(check, Date.now() - started < 120_000 ? 4_000 : 20_000)
}
onMounted(() => {
  tick = setInterval(() => { now.value = Date.now() }, 1000)
  if (WATCHED.has(v.value.status)) poll = setTimeout(check, 1500)
})
onBeforeUnmount(() => {
  clearInterval(tick)
  clearTimeout(poll)
})

const paying = ref(false)
const payProblem = ref<string | null>(null)
async function pay() {
  paying.value = true
  payProblem.value = null
  try {
    const r = await $fetch<{ authorizationUrl: string }>(`/api/bookings/${code}/pay`, { method: 'POST', body: { token } })
    window.location.assign(r.authorizationUrl)
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string }, statusCode?: number }
    payProblem.value = err.statusCode ? (err.data?.statusMessage ?? 'I couldn\'t open the payment just now.') : 'No signal. Try again when you\'re back online.'
    paying.value = false
    await refresh()
  }
}

useSeoMeta({ title: () => `Booking ${code} · ${appName}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-24 pt-6 font-sans">
    <p class="text-sm font-bold text-theme-muted">Booking {{ v.code }}</p>
    <div class="mt-1.5 flex items-center gap-2.5">
      <span v-if="words.tone === 'good'" class="tick" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M5 12l5 5 9-10" /></svg></span>
      <h1 class="font-heading text-3xl font-extrabold tracking-[-0.02em]">{{ checking ? 'Checking your payment…' : words.headline }}</h1>
    </div>
    <p class="mt-1.5 text-base">{{ occasion?.name ?? 'Your trip' }}, {{ day(v.date, true) }}<template v-if="v.nights">, {{ v.nights === 1 ? '1 night' : `${v.nights} nights` }}</template>, {{ v.guests === 1 ? '1 person' : `${v.guests} people` }}.</p>
    <p class="mt-1 text-sm text-theme-muted" aria-live="polite">{{ checking ? 'Paystack is telling me. This page updates by itself.' : words.line }}</p>

    <!-- Places held: the countdown and Pay -->
    <div v-if="v.status === 'awaiting_payment' && countdown && !checking" class="panel is-tint mt-4">
      <p class="font-extrabold">Your places are held for <span class="tabular-nums">{{ countdown }}</span></p>
      <p class="mt-1 text-sm">Pay {{ cedis(payAmount) }} to keep them.</p>
    </div>

    <!-- A quote: the host's note and the last day to pay (#39) -->
    <div v-if="v.status === 'quoted'" class="panel is-tint mt-4">
      <p class="font-extrabold">Pay {{ cedis(payAmount) }}<template v-if="v.quoteValidUntil"> by {{ day(v.quoteValidUntil) }}</template> to book it</p>
      <p v-if="v.quoteNote" class="mt-1 text-sm">From your host: "{{ v.quoteNote }}"</p>
    </div>

    <ul class="panel mt-4 space-y-3" aria-label="Your day">
      <li v-for="l in v.lines" :key="`${l.product}-${l.day}`" class="flex items-start gap-3 text-sm">
        <b v-if="timed" class="w-11 shrink-0 tabular-nums">{{ l.startTime ?? '' }}</b>
        <span class="min-w-0 flex-1">{{ l.label }}<span v-if="v.nights" class="block text-[0.8125rem] text-theme-muted">{{ day(l.date) }}</span></span>
        <span class="pill" :class="`is-${l.status}`">{{ LINE[l.status] ?? l.status }}</span>
      </li>
    </ul>

    <div class="panel mt-3 space-y-1 text-sm">
      <p v-if="v.totalPesewas != null" class="row"><span>Total</span><b>{{ cedis(v.totalPesewas) }}</b></p>
      <p v-else class="row"><span>Total</span><span>Being priced</span></p>
      <p v-if="v.netPesewas" class="row"><span>Paid</span><span>{{ cedis(v.netPesewas) }}</span></p>
      <p v-if="v.refundedPesewas" class="row text-theme-muted"><span>Refunded</span><span>{{ cedis(v.refundedPesewas) }}</span></p>
      <p v-if="left && v.status !== 'awaiting_payment' && v.netPesewas" class="row"><span><b>Left to pay</b><template v-if="v.balanceDueDate">, by {{ day(v.balanceDueDate) }}</template></span><b>{{ cedis(left) }}</b></p>
      <button v-if="PAYABLE.has(v.status) && payAmount && !checking && (v.status !== 'awaiting_payment' || countdown)" type="button" class="btn mt-3 w-full" :disabled="paying" @click="pay">
        {{ paying ? 'Opening Paystack…' : FIRST_PAYMENT.has(v.status) ? `Pay ${cedis(payAmount)}` : `Pay the balance, ${cedis(payAmount)}` }}
      </button>
      <p v-if="payProblem" class="mt-2 font-semibold text-ds-danger" role="alert">{{ payProblem }}</p>
    </div>

    <!-- Plan it with your group (#287, D66): once booked -->
    <PlanWithGroup v-if="TRIP_STATUSES.has(v.status)" :code="v.code" :token="token" class="mt-4" />

    <p v-if="v.status === 'expired'" class="mt-4 text-sm"><NuxtLink :to="`/plan/${v.theme}`" class="font-bold underline underline-offset-2">Plan it again</NuxtLink></p>

    <p class="mt-6 text-[0.8125rem] text-theme-muted">
      {{ terms ? `${terms} ` : '' }}Sold by {{ seller }}; each partner runs their part. Keep this page's link: it's how you get back to your booking.
    </p>
  </div>
</template>

<style scoped>
.tick { display: grid; place-items: center; width: 2.25rem; height: 2.25rem; flex: none; border-radius: 999px; background: var(--ds-calm); color: var(--ds-success); }
.panel { padding: 1rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); background: var(--theme-surface, var(--ds-surface-raised)); }
.panel.is-tint { border-color: transparent; background: var(--ds-surface-tint); }
.row { display: flex; justify-content: space-between; gap: 0.75rem; }
.pill { flex: none; padding: 0.125rem 0.625rem; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.75rem; font-weight: 700; }
.pill.is-accepted { background: var(--ds-calm); color: var(--ds-success); }
.pill.is-held { background: var(--ds-surface-tint); color: var(--ds-warning); }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 1rem; font-weight: 800; }
.btn:disabled { opacity: 0.7; }
</style>
