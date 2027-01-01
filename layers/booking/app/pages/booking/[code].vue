<script setup lang="ts">
/**
 * The trip hub (#114, chosen 6 Dec on the canvas: B on phones, C on laptops),
 * at /booking/<code>?token=…, the booking's signed link (D69) and the page
 * Paystack returns to (D72). No account. One page per trip:
 *  - the pass: status, code, when, who, the countdown, what's left to pay;
 *  - Next up (nextUp()): the one thing to do now, from paying to the day itself;
 *  - The day (each stop at its time, where to meet, Directions, Add to my calendar),
 *    Pay (money and each payment), Group (Plan it with your group, #287) and Help
 *    (Ask a person on WhatsApp, the terms). Tabs on phones; all at once on laptops.
 * Messages show only what exists today: no thread until WhatsApp updates arrive (#43).
 * A booking an assistant made shows the terms tick above Pay until the person agrees (#358, D85).
 * It never decides anything itself: Pay asks the server for a checkout, and only the
 * server marks anything paid. No contact details are shown or kept here.
 * docs/code/34-bookings.md, "Trip hub".
 */
import type { GuestChange, GuestOffers } from '../../../shared/utils/weatherChange'
import type { TripStop } from '../../../shared/utils/tripCard'
import type { GuestCar } from '../../../../tripdays/shared/utils/rideCar'
import type { VehicleKind } from '../../../../catalogue/shared/utils/vehicles'
import type { KeepRules } from '../../../../themes/shared/utils/keepOnPhone'

definePageMeta({ layout: 'guest', auth: false })
/** The terms' version under System → Bookings (#657) */
const bookingWords = useBookingWords()

interface View {
  code: string
  /** Weather changes and, for each stop that can still change, its priced choices (#590, D261) */
  weatherChanges?: GuestChange[]
  weatherOffers?: Record<string, GuestOffers>
  /** Push reminders go this many days ahead (System → Reminders, #660) */
  reminderDays: number
  /** When the app is offered (System → Planner, #980) */
  keep: KeepRules
  /** People around (#935): offered on this trip, and how many wait for an answer; null when it isn't */
  around?: { on: boolean, waiting: number, unread: number, chats: boolean } | null
  status: string
  theme: string
  /** Booked from a surprise plan (#134, D180) */
  surprise?: boolean
  date: string
  nights: number | null
  guests: number
  totalPesewas: number | null
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  holdExpiresAt: string | null
  policy: { name: string, refundTiers: Array<{ minDaysBefore: number, refundPercent: number }>, summary: string | null, cancellation?: string | null } | null
  /** The launch terms it was made under (#659) */
  launchTerms?: Array<{ minDaysBefore: number, refundPercent: number }> | null
  lines: Array<{
    product: string, label: string, day: number, date: string, startTime: string | null, units: number | null, unitLabel: string | null, nightRates?: NightRateGroup[] | null, amountPesewas: number | null, status: string, partnerDueAt?: string | null, refundTiers?: Array<{ minDaysBefore: number, refundPercent: number }> | null
    /** An airport pick-up's flight and who's on it (#540, D262) */
    arrival?: { flight: string, at: string, people: number, childSeats: number, bags: number, out?: true, nextDay?: true } | null
    /** The forecast for an outdoor stop, and a move asked for because of it (#135, D181) */
    weather?: { checkedAt: string, rainMm: number | null, windKmh: number | null, tempC: number | null, over: boolean, better: { time: string } | null, options: Array<{ time: string, rainMm: number | null, windKmh: number | null, room: boolean, over: boolean }> } | null
    weatherKept?: boolean
    /** Ordered in the flat (#66): on the bill, not in the day */
    inStay?: boolean
    move?: { to: string | null, answer: string | null } | null
  }>
  /** The taxes in the total, as guests may see them (#549, D215) */
  taxes?: { lines: Array<{ label: string, rateBp: number, amountPesewas: number }>, more: boolean } | null
  /** Which car is coming (#1123); a view this phone kept from before has none */
  rides?: Array<{ product: string, day: number, date: string, time: string, label: string, by: string, booked: VehicleKind, cars: GuestCar[], opensAt: string, km: number | null, amountPesewas: number | null, units: number | null, ask: { id: string, words: string, colour: string, kind: VehicleKind, seats: number, bigBags: number, people: number, backPesewas: number, until: string } | null }>
  paidPesewas: number
  refundedPesewas: number
  onItsWayPesewas: number
  /** A company pays it on credit (#583) */
  onCredit: boolean
  netPesewas: number
  /** Left to pay, as checkout asks for it (#918); a view this phone kept from before has none */
  leftPesewas?: number | null
  firstPaymentPesewas?: number | null
  payments: Array<{ reference: string, purpose: string, amountPesewas: number, status: string, paidAt?: string | null, giftCard?: boolean, taxedAtSale?: boolean, refundedPesewas?: number }>
  /** Gift cards can pay here (#62, D170) */
  giftCards?: boolean
  /** The guest's own code for friends, once earned (#62, D171) */
  organisedBy?: { name: string, slug: string | null } | null
  referral?: { code: string, friendOffPesewas: number, friendMinPesewas: number, rewardPesewas: number, rewardFalls?: boolean } | null
  /** In-stay orders, and the menu of a flat they are staying in now (#66, D310) */
  inStay?: { orders: Array<{ id: string, status: string, items: Array<{ id: string, label: string, date: string, time: string, amountPesewas: number, status: string, refundSent: boolean, title: string }> }>, menus: Array<{ unit: string, path: string }> }
  /** A quote's last day to pay, and the host's note (#39) */
  quoteValidUntil?: string | null
  /** A split booking (#101): what the booker owes now, as checkout charges it (#600); null when not split */
  splitDuePesewas?: number | null
  /** A split quote's deadline (#534): sooner than the quote's last day */
  splitDueBy?: string | null
  quoteNote?: string | null
  /** False for a booking an assistant made until the person agrees here (#358, D85) */
  termsAccepted?: boolean
  /** An offer code and what it took off (D100); the lines add up to totalPesewas + discountPesewas */
  promoCode?: string | null
  foundingAsks?: string | null
  discountPesewas?: number
  /** The part of it that is the organiser's place (#1100) */
  organiserRewardPesewas?: number
  /** A company's invoice in force (#63, D224) */
  invoice?: string | null
}
interface Trip { title: string | null, occasion: string, invite: string | null, stops: TripStop[] }

const route = useRoute()
const directions = useDirections()
const code = String(route.params.code ?? '').toUpperCase()
const token = typeof route.query.token === 'string' ? route.query.token : ''
const config = useRuntimeConfig().public
const appName = useSiteBrand().name
const seller = config.sellerName as string

const { data: view, error, refresh } = await useFetch<View>(`/api/bookings/${code}`, { query: { token }, key: `booking-${code}` })
if (error.value || !view.value) throw createError({ statusCode: 404, statusMessage: 'Booking not found', fatal: true })
const v = computed(() => view.value!)

// The occasion's look, from the cached list
const { data: themes } = await useFetch<Array<{ slug: string, name: string, tokens: ThemeTokens }>>('/api/themes', { default: () => [], key: 'themes-list' })
const occasion = computed(() => themes.value.find(t => t.slug === v.value.theme) ?? null)
usePageManifest(() => pocketed.value.to)
// By the booking's own occasion, so a funeral stays quiet when the list didn't load or no longer has it (D420)
useThemeSkin(computed(() => ({ slug: v.value.theme, tokens: occasion.value?.tokens ?? null })))
const mood = computed(() => motionOf(v.value.theme, occasion.value?.tokens))
/** A funeral: the words after the trip, and on its day, are quieter (#903) */
const quiet = computed(() => isQuiet(v.value.theme))

/* The day itself (#132, D204): from the trip's first day to the day after its last, the Now card leads; its own data says whether it's live */
const liveWindow = computed(() => {
  if (!TRIP_STATUSES.has(v.value.status)) return false
  const today = new Date().toISOString().slice(0, 10)
  const end = new Date(Date.parse(`${v.value.date}T00:00:00Z`) + ((v.value.nights ?? 0) + 1) * 86_400_000).toISOString().slice(0, 10)
  return today >= v.value.date && today <= end
})
/* Fetched here (LiveDay reads the same key), so the server sends Now or Next up, never both */
const { data: liveState } = liveWindow.value
  ? await useFetch<{ live: boolean }>(`/api/bookings/${code}/live`, { query: { token }, key: `live-${code}` })
  : { data: ref(null) }
const liveOn = computed(() => liveState.value?.live === true)

/** The trip is over (#742): How was it? asks the server whether it can be rated */
const tripOver = computed(() => TRIP_STATUSES.has(v.value.status) && new Date().toISOString().slice(0, 10) > new Date(Date.parse(`${v.value.date}T00:00:00Z`) + (v.value.nights ?? 0) * 86_400_000).toISOString().slice(0, 10))
/* The booking confirmed (#113): once per phone, the occasion's moment over the pass and a buzz */
const BOOKED = new Set(['confirmed', 'balance_due', 'paid'])
/** Reminders on this phone (#246): a booked trip that hasn't happened */
const remindable = computed(() => !!v.value && TRIP_STATUSES.has(v.value.status) && v.value.status !== 'completed' && v.value.date >= new Date().toISOString().slice(0, 10))
/*
 * The app on this phone (#980, D389): offered once booked, until the trip is over, and not on the day itself, when the Now card leads.
 * Added any way, before or after, it opens on this trip: the soonest one whose page was opened here; not on one called off or over.
 */
const pocket = usePocket()
const keepable = computed(() => BOOKED.has(v.value.status) && !tripOver.value && !liveOn.value)
const pocketed = computed(() => ({ to: `/booking/${code}?token=${encodeURIComponent(token)}`, until: new Date(Date.parse(`${v.value.date}T00:00:00Z`) + ((v.value.nights ?? 0) + 1) * 86_400_000).toISOString().slice(0, 10) }))
function repocket() {
  const kept = pocket.read()
  const next = pocketAfter(kept, pocketed.value, BOOKED.has(v.value.status), todayIso())
  if (next) pocket.put(next)
  else if (kept) pocket.empty()
}
const CELEBRATED = 'senchi:celebrated'
const celebrating = ref(false)
const buzz = useBuzz()
function celebrateOnce() {
  if (!BOOKED.has(v.value.status)) return
  let seen: string[] = []
  try {
    seen = JSON.parse(localStorage.getItem(CELEBRATED) || '[]')
  }
  catch { /* storage off: celebrate, and again next time */ }
  if (Array.isArray(seen) && seen.includes(code)) return
  try {
    localStorage.setItem(CELEBRATED, JSON.stringify([...(Array.isArray(seen) ? seen : []), code].slice(-30)))
  }
  catch { /* storage off */ }
  celebrating.value = true
  buzz('booked')
}

/* Once booked, the trip card's data gives the day's times and meeting points (#287) */
const { data: tripData, refresh: refreshTrip } = await useAsyncData(`trip-${code}`, async () => {
  if (!TRIP_STATUSES.has(view.value?.status ?? '')) return null
  try {
    const { path } = await $fetch<{ path: string }>(`/api/bookings/${code}/trip`, { query: { token } })
    const trip = await $fetch<Trip>(`/api/trips/${path.slice(3)}`)
    return { path, trip }
  }
  catch {
    return null // the day still shows from the booking's own lines
  }
})
const trip = computed(() => tripData.value?.trip ?? null)

const cedis = (p: number | null | undefined) => formatCedis(p) ?? ''
const day = (iso: string, long = false) => formatDate(new Date(`${iso}T00:00:00Z`), long ? { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' } : { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const todayIso = () => new Date().toISOString().slice(0, 10)
const words = computed(() => statusWords(v.value.status, { paidAny: v.value.paidPesewas > 0, balancePesewas: v.value.balancePesewas, quiet: quiet.value }))
// The server's own sum (#918, D391): money given back as a goodwill isn't asked for again
const left = computed(() => v.value.cancelCharge ? v.value.cancelCharge.leftPesewas : v.value.leftPesewas !== undefined ? v.value.leftPesewas : v.value.totalPesewas == null ? null : v.value.status === 'paid' ? 0 : Math.max(v.value.totalPesewas - v.value.netPesewas, 0))
// Paid by gift cards taxed when they were bought (#568, D215): those taxes aren't charged again
const cardTaxed = computed(() => v.value.payments.filter(p => p.status === 'success' && p.taxedAtSale).reduce((n, p) => n + p.amountPesewas - (p.refundedPesewas ?? 0), 0))
/** The priced stops on the bill (#549): one line each, as the total adds them up; not a flight riding in another's cars (#737) */
const billLines = computed(() => v.value.lines.filter(l => l.status !== 'cancelled' && l.amountPesewas != null && l.units !== 0))
// What the server's checkout will charge (#600): on a split booking, the booker's own share due now
const payAmount = computed(() => guestPayAmount(v.value))
const checking = computed(() => checkingPayment(v.value))
// The policy's own cancellation words when the view has them (as the Book sheet shows), else its tiers in one line
// With no scale of its own, the launch terms it was made under (#659), else as built; still to be agreed (an assistant's booking), the ones agreeing keeps
const terms = computed(() => v.value.policy?.cancellation ?? termsLine(v.value.policy?.refundTiers?.length ? v.value.policy.refundTiers : needsTerms.value ? bookingWords.value.launchTerms : (v.value.launchTerms ?? LAUNCH_TERMS)))
const LINE: Record<string, string> = { quoted: 'Priced', held: 'Held', accepted: 'Booked', requested: 'Partner confirms', to_price: 'To price', declined: 'Not available', cancelled: 'Cancelled' }
const PURPOSE: Record<string, string> = { deposit: 'Deposit', balance: 'Balance', full: 'Paid in full', share: 'Share' }
/** The line a stop came from: an airport pick-up's arrival by its place among its product's arrival lines (#540) */
const lineOf = (s: { product: string, day: number, arrival?: number }) => s.arrival != null
  ? v.value.lines.filter(l => l.product === s.product && l.arrival)[s.arrival] ?? v.value.lines.find(l => l.product === s.product && l.day === s.day)
  : v.value.lines.find(l => l.product === s.product && l.day === s.day && !l.arrival) ?? v.value.lines.find(l => l.product === s.product && !l.arrival)
const lineStatus = (s: { product: string, day: number, arrival?: number }) => lineOf(s)?.status ?? null

/* The day: the trip card's stops once booked, else the booking's own lines */
/* Weather (#135, D181): a stop's forecast in a few words, and whether any stop needs the guest's eye */
const weatherOf = (s: { product: string, day: number, arrival?: number }) => lineOf(s)?.weather ?? null
const forecastWords = (w: { rainMm: number | null, windKmh: number | null, tempC: number | null, over: boolean }) => w.over
  ? [w.rainMm ? `Rain ${w.rainMm} mm` : null, w.windKmh ? `wind ${w.windKmh} km/h` : null].filter(Boolean).join(', ')
  : `${w.rainMm ? `Showers ${w.rainMm} mm` : 'Dry'}${w.tempC != null ? ` · ${w.tempC}°` : ''}`
/* Planning from abroad (#131, D182): Ghana time beside the guest's own clock, worked out on the phone after the page loads */
const clockNote = ref<string | null>(null)
onMounted(() => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  clockNote.value = tripClockNote(zone, [v.value.date, ...v.value.lines.map(l => l.date)], d => day(d, true))
})
const weatherNeeded = computed(() => v.value.lines.some(l => (l.weather?.over && !l.weatherKept) || (l.move && (!l.move.answer || l.move.answer === 'yes'))) || (v.value.weatherChanges ?? []).some(c => ['asked', 'held', 'applied'].includes(c.status)))
const stops = computed<TripStop[]>(() => trip.value?.stops ?? v.value.lines.filter(l => !l.inStay).map((l, i) => ({ product: l.product, time: l.startTime?.slice(0, 5) ?? '', label: l.label, date: l.date, day: l.day, place: null, transfer: false,
  // An airport pick-up's arrival: its place among its product's arrival lines (#540)
  ...(l.arrival ? { arrival: v.value.lines.slice(0, i).filter(x => x.product === l.product && x.arrival).length } : {}) })))
/* In your flat (#66): what they ordered there, and the way to order more; the menu's page knows this phone by the link passed on */
const flatOrders = computed(() => (v.value.inStay?.orders ?? []).filter(o => o.status === 'paid').flatMap(o => o.items.map(i => ({ ...i, onCredit: o.onCredit }))))
const flatMenus = computed(() => v.value.inStay?.menus ?? [])
function toMenu() {
  try { sessionStorage.setItem('senchi:stay-from', JSON.stringify({ code, token })) }
  catch { /* private mode: the menu asks for the booking code */ }
}
/** A ride still to come with a car chosen or a question to answer */
const rides = computed(() => (v.value.rides ?? []).filter(r => r.date >= todayIso() && !(liveOn.value && r.date === todayIso() && !r.ask)))
const dayDates = computed(() => [...new Set(stops.value.map(s => s.date))])
/** Each airport pick-up's flight (#540, D262), the driver tracks it; and each flight home with when its car leaves (#644) */
const flightsOf = (out: boolean) => v.value.lines.filter(l => l.arrival && !!l.arrival.out === out).sort((a, b) => (out ? `${a.date}${a.startTime}` : `${a.date}${a.arrival!.at}`).localeCompare(out ? `${b.date}${b.startTime}` : `${b.date}${b.arrival!.at}`)).map(l => ({ date: l.date, car: out ? l.startTime?.slice(0, 5) ?? null : null, words: arrivalWords(l.arrival!) }))
const arrivals = computed(() => flightsOf(false))
const departures = computed(() => flightsOf(true))
const meet = computed(() => trip.value ? meetPoint(trip.value.stops) : null)
const gateOpen = ref(false)
/** A ride that fetches them, not one from or to the airport: they can pin where (#1307) */
const ownGate = computed(() => trip.value?.stops.some(s => s.transfer && s.arrival == null && s.date >= todayIso()) && ['awaiting_partner', 'confirmed', 'balance_due', 'paid'].includes(v.value.status) ? `/pickup/${code}?token=${encodeURIComponent(token)}` : null)
const title = computed(() => trip.value?.title ?? occasion.value?.name ?? 'Your trip')

/* The countdown and the hold, ticking once a second */
const now = ref(Date.now())
const countdown = computed(() => holdLeft(v.value.holdExpiresAt, now.value))
const daysTo = computed(() => countdownWords(v.value.date, todayIso()))
/** When the partners asked must answer (#658, #677): each stop keeps the time it was given */
const partnerBy = computed(() => partnerByWords(v.value.lines.filter(l => l.status === 'requested' && l.partnerDueAt).map(l => ({ label: l.label, partnerDueAt: String(l.partnerDueAt) }))))
const next = computed(() => nextUp({
  status: v.value.status,
  today: todayIso(),
  tripDate: v.value.date,
  checking: checking.value,
  holdLeft: countdown.value,
  payNow: cedis(payAmount.value),
  // A split booking (#600): what's left is the booker's own, as Pay asks; the group's total isn't theirs to pay
  left: v.value.splitDuePesewas != null ? (payAmount.value ? cedis(payAmount.value) : null) : left.value && v.value.paidPesewas ? cedis(left.value) : null,
  total: v.value.splitDuePesewas != null ? null : cedis(v.value.totalPesewas),
  splitPaid: v.value.splitDuePesewas === 0,
  dueWords: v.value.status === 'quoted' ? (v.value.splitDueBy ? day(String(v.value.splitDueBy).slice(0, 10)) : v.value.quoteValidUntil ? day(v.value.quoteValidUntil) : null) : (v.value.balanceDueDate ? day(v.value.balanceDueDate) : null),
  meet: meet.value,
  paidAny: v.value.paidPesewas > 0,
  charge: v.value.cancelCharge ? { total: cedis(v.value.cancelCharge.chargePesewas), left: v.value.cancelCharge.leftPesewas ? cedis(v.value.cancelCharge.leftPesewas) : null } : null,
  partnerBy: partnerBy.value,
  partnerWindow: answerWindowWords(bookingWords.value.partnerAnswer),
  quiet: quiet.value
}))

/* Tabs on phones; on laptops every panel shows */
const TABS = [{ key: 'day', label: 'The day' }, { key: 'pay', label: 'Pay' }, { key: 'group', label: 'Group' }, { key: 'help', label: 'Help' }] as const
type Tab = typeof TABS[number]['key']
const tab = ref<Tab>('day')
const tabEls = ref<HTMLAnchorElement[]>([])
/** The page's script has arrived: buttons that need it work from now (slow 3G, #52) */
const ready = ref(false)
function onTabKey(e: KeyboardEvent, i: number) {
  const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
  if (to < 0) return
  e.preventDefault()
  tab.value = TABS[to]!.key
  tabEls.value[to]?.focus()
}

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
    const was = v.value.status
    view.value = await $fetch<View>(`/api/bookings/${code}`, { query: { token, check: '1' } })
    if (was !== v.value.status) await refreshTrip()
  }
  catch { /* no signal: try again next round */ }
  poll = setTimeout(check, Date.now() - started < 120_000 ? 4_000 : 20_000)
}
/** Back online: fetch the latest at once, then keep watching if it still needs it */
/** Read again after a tap. A read that fails leaves the page as it is: `refresh()` would empty it */
async function reread() {
  try { view.value = await $fetch<View>(`/api/bookings/${code}`, { query: { token } }) }
  catch { /* the next look has it */ }
}
async function catchUp() {
  try {
    view.value = await $fetch<View>(`/api/bookings/${code}`, { query: { token, check: '1' } })
    await refreshTrip()
  }
  catch { /* still no way through: the next round tries again */ }
  clearTimeout(poll)
  if (WATCHED.has(v.value.status)) poll = setTimeout(check, 4000)
}
onMounted(() => {
  ready.value = true
  // A tab tapped before the script arrived left its panel in the address: take it over
  const fromHash = TABS.find(t => location.hash === `#panel-${t.key}`)
  if (fromHash) {
    tab.value = fromHash.key
    history.replaceState(history.state, '', location.pathname + location.search)
  }
  tick = setInterval(() => { now.value = Date.now() }, 1000)
  if (WATCHED.has(v.value.status)) poll = setTimeout(check, 1500)
  celebrateOnce()
  repocket()
})
watch(() => [v.value.status, v.value.date, v.value.nights], () => {
  if (!ready.value) return
  celebrateOnce()
  repocket()
})
onBeforeUnmount(() => {
  clearInterval(tick)
  clearTimeout(poll)
})

/*
 * A booking an assistant made (#358, D85): the person agrees to the terms here before
 * their first payment. The tick shows when the booking says the terms aren't agreed yet,
 * or when the server answers that they're needed; Pay sends acceptTerms with the token.
 */
const serverWantsTerms = ref(false)
const needsTerms = computed(() => v.value.termsAccepted === false || serverWantsTerms.value)
const agreed = ref(false)
const tickNext = ref<{ focus: () => void } | null>(null)
const tickPanel = ref<{ focus: () => void } | null>(null)
// One row per stop, though a stop on two days of a trip has a line for each
const ownTerms = computed(() => [...new Map(v.value.lines.filter(l => l.refundTiers?.length).map(l => [l.product, { product: l.product, label: l.label, line: termsLine(l.refundTiers) }])).values()])
const termsProblem = ref<string | null>(null)
const focusTick = () => nextTick(() => (tickNext.value ?? tickPanel.value)?.focus())
/** A gift card needs the terms ticked first, like Pay (D85) */
function askTerms() {
  serverWantsTerms.value = true
  termsProblem.value = 'Tick the box to agree to the booking terms.'
  focusTick()
}

const paying = ref(false)
const payProblem = ref<string | null>(null)
// Which Pay was tapped, so its message shows beside it even if the page changes underneath
const payFrom = ref<'next' | 'panel'>('next')
async function pay(from: 'next' | 'panel' = 'next') {
  payFrom.value = from
  payProblem.value = null
  termsProblem.value = null
  if (needsTerms.value && !agreed.value) {
    termsProblem.value = 'Tick the box to agree to the booking terms.'
    focusTick()
    return
  }
  paying.value = true
  try {
    const body = needsTerms.value ? { token, acceptTerms: true as const, termsVersion: bookingWords.value.termsVersion } : { token }
    const r = await $fetch<{ authorizationUrl: string }>(`/api/bookings/${code}/pay`, { method: 'POST', body })
    window.location.assign(r.authorizationUrl)
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string, data?: { needsTerms?: boolean } }, statusCode?: number }
    paying.value = false
    // The terms are needed after all (another tab, an older page): show the tick, not an error
    if (err.statusCode === 409 && err.data?.data?.needsTerms) {
      serverWantsTerms.value = true
      agreed.value = false
      termsProblem.value = 'Tick the box to agree to the booking terms.'
      focusTick()
      return
    }
    payProblem.value = err.statusCode ? (err.data?.statusMessage ?? 'I couldn\'t open the payment just now.') : 'No signal. Try again when you\'re back online.'
    await refresh()
  }
}
const canPay = computed(() => (PAYABLE.has(v.value.status) || !!v.value.cancelCharge) && !!payAmount.value && !checking.value && (v.value.status !== 'awaiting_payment' || !!countdown.value))
const payLabel = computed(() => paying.value ? 'Opening Paystack…' : FIRST_PAYMENT.has(v.value.status) ? `Pay ${cedis(payAmount.value)}` : v.value.cancelCharge ? `Pay the charge, ${cedis(payAmount.value)}` : `Pay the balance, ${cedis(payAmount.value)}`)

function addToCalendar() {
  const ics = buildIcs(tripEvents(stops.value.filter(s => s.time)), { name: title.value, uid: `booking-${code}`, brand: { name: appName }, url: tripData.value && !v.value.surprise ? `${window.location.origin}${tripData.value.path}` : undefined, note: 'Times are the plan; each partner confirms theirs.' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  a.download = `${v.value.theme}-${v.value.date}.ics`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
// The page without its link: whoever answers knows which booking, and the link stays private
const ask = computed(() => whatsappLink(config.supportWhatsapp as string | undefined, `${String(config.baseURL || '').replace(/\/$/, '')}/booking/${code}`))

useSeoMeta({ title: () => `Booking ${code} · ${appName}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="hub mx-auto px-4 pb-24 pt-5 font-sans">
    <div class="hub-main">
      <!-- No signal (#52): the page comes from the phone; say how old it may be, and catch up when the signal is back -->
      <OfflineNote text="No signal. This is your trip as it was when you last opened this page; payments and changes show when you're back online." @back="catchUp" />
      <!-- The pass: what, when, who, and what's left -->
      <DsTicket as="section" variant="filled" stub="end" class="pass" :aria-label="`Booking ${v.code}`">
        <LazyBookedMoment v-if="celebrating" :mood="mood" :occasion="v.theme" @done="celebrating = false" />
        <div class="pass-main">
          <p class="text-[0.8125rem] font-semibold">{{ checking ? 'Checking your payment…' : words.headline }} · {{ v.code }}</p>
          <h1 class="mt-0.5 font-heading text-2xl font-extrabold leading-tight">{{ title }}</h1>
          <p v-if="daysTo && !['cancelled', 'refunded', 'expired'].includes(v.status)" class="mt-2 text-base font-extrabold">{{ daysTo }}</p>
        </div>
        <template #stub>
          <div class="pass-stub">
            <p><span class="stub-label">When</span><b>{{ day(v.date) }}</b><span v-if="v.nights" class="block text-xs">{{ v.nights === 1 ? '1 night' : `${v.nights} nights` }}</span></p>
            <p><span class="stub-label">Who</span><b>{{ v.guests === 1 ? '1 person' : `${v.guests} people` }}</b></p>
            <p v-if="left && (v.paidPesewas || v.cancelCharge)"><span class="stub-label">Left to pay</span><b>{{ cedis(left) }}</b></p>
            <p v-else-if="v.totalPesewas != null"><span class="stub-label">Total</span><b>{{ cedis(v.totalPesewas) }}</b></p>
          </div>
        </template>
      </DsTicket>
      <!-- Tickets to a public hunt (#1336): nothing on any other booking -->
      <HuntTicketCard :code="v.code" :token="token" />
      <!-- A tour organiser's trip (#992) -->
      <p v-if="v.organisedBy" class="mt-3 text-sm">Organised by <NuxtLink v-if="v.organisedBy.slug" :to="`/o/${v.organisedBy.slug}`" class="font-bold underline underline-offset-2">{{ v.organisedBy.name }}</NuxtLink><b v-else>{{ v.organisedBy.name }}</b></p>
      <!-- Booked from a surprise plan (#134, D180) -->
      <p v-if="v.surprise" class="surprise-note mt-3">A surprise: keep this page, its messages and its calendar entry to yourself. The partners know not to contact the person it's for, and it has no link to share with them.</p>

      <!-- The forecast crossed a partner's line on an outdoor stop (#135, D181) -->
      <LazyWeatherNotice v-if="weatherNeeded" :lines="v.lines" :changes="v.weatherChanges" :offers="v.weatherOffers" :code="v.code" :token="token" class="mt-3" @changed="refresh()" />

      <!-- On the day (#132): Now, then the rest, the whole day, check-in, share -->
      <LazyLiveDay v-if="liveOn" :code="v.code" :token="token" :occasion="title" :ask="ask" :quiet="quiet" />

      <!-- Which car is coming (#1123), and a smaller one's question: today's is on the Now card -->
      <LazyGuestRideCar v-for="r in rides" :key="`${r.product}-${r.day}-${r.date}`" :ride="r" :code="v.code" :token="token" class="mt-3" @changed="reread()" />

      <!-- Next up: the one thing to do now (the Now card takes its place on the day, unless money is still owed) -->
      <section v-if="!liveOn || next.action === 'pay'" class="next mt-3" aria-labelledby="next-h">
        <p class="next-label">Next up</p>
        <h2 id="next-h" class="mt-1 text-lg font-extrabold leading-snug" aria-live="polite">{{ next.title }}</h2>
        <p v-if="next.line" class="mt-0.5 text-sm">{{ next.line }}</p>
        <p v-if="v.status === 'quoted' && v.quoteNote" class="mt-1.5 text-sm">From your host: "{{ v.quoteNote }}"</p>
        <TermsAgree v-if="next.action === 'pay' && canPay && needsTerms" ref="tickNext" v-model="agreed" id-for="agree-next" :terms="terms" :own="ownTerms" :seller="seller" :problem="termsProblem" :disabled="!ready" />
        <button v-if="next.action === 'pay' && canPay" type="button" class="btn is-main mt-3 w-full" :disabled="paying || !ready" @click="pay('next')">{{ payLabel }}</button>
        <LazyGiftCardPay v-if="next.action === 'pay' && canPay && v.giftCards && !v.cancelCharge" hydrate-on-visible :code="v.code" :token="token" :needs-terms="needsTerms" :agreed="agreed" :disabled="paying || !ready" @paid="refresh()" @want-terms="askTerms" />
        <a v-else-if="next.action === 'directions' && meet?.place" :href="directions(meet.place, meet.at)" target="_blank" rel="noopener" class="btn is-quiet mt-3 w-full">Directions</a>
        <NuxtLink v-else-if="next.action === 'plan-again' || next.action === 'plan-another'" :to="planPath(v.theme)" class="btn is-quiet mt-3 w-full">{{ next.action === 'plan-again' ? 'Plan it again' : 'Plan another trip' }}</NuxtLink>
        <p v-if="payProblem && payFrom === 'next'" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ payProblem }}</p>
      </section>

      <!-- The app, offered in the page (#980): never beside a payment that has to be made first -->
      <KeepOnPhone v-if="keepable" kind="trip" :rules="v.keep" :pocket="pocketed" :quiet="mood === 'still'" />

      <!-- How was it? (#742, D334): stars and a few words, once the trip is over -->
      <LazyHowWasIt v-if="tripOver" :code="v.code" :token="token" class="mt-3" />

      <!-- In your flat (#66, D310): orders during the stay -->
      <section v-if="flatMenus.length || flatOrders.length" class="card mt-3" aria-labelledby="flat-h">
        <h2 id="flat-h" class="text-base font-extrabold">In your flat</h2>
        <ul v-if="flatOrders.length" class="mt-2 space-y-2 text-sm">
          <li v-for="o in flatOrders" :key="o.id" class="row"><span>{{ o.label }}<span class="block text-[0.8125rem] text-theme-muted">{{ day(o.date) }}{{ o.time ? `, ${o.time}` : '' }} · {{ o.title }}</span></span><span class="text-right">{{ o.status === 'cant' ? `${cedis(o.amountPesewas)} ${o.onCredit ? 'off your company\'s bill' : o.refundSent ? 'refunded' : 'coming back'}` : cedis(o.amountPesewas) }}</span></li>
        </ul>
        <p v-else class="mt-1 text-sm">Breakfast, dinner, a celebration or a day out, ordered from your phone.</p>
        <a v-for="m in flatMenus" :key="m.path" :href="m.path" class="btn is-quiet mt-3 w-full" @click="toMenu">{{ flatOrders.length ? 'Order something else' : 'See the menu' }}{{ flatMenus.length > 1 ? ` for ${m.unit}` : '' }}</a>
      </section>

      <!-- Tabs, on phones and tablets -->
      <div class="tabs mt-5" role="tablist" aria-label="Your trip">
        <!-- Links before the page's script arrives (slow 3G, #52): the tapped panel shows by itself (:target) -->
        <a
          v-for="(t, i) in TABS"
          :id="`tab-${t.key}`"
          :key="t.key"
          :ref="el => { if (el) tabEls[i] = el as HTMLAnchorElement }"
          :href="`#panel-${t.key}`"
          role="tab"
          class="tab"
          :aria-selected="tab === t.key"
          :aria-controls="`panel-${t.key}`"
          :tabindex="tab === t.key ? 0 : -1"
          @click.prevent="tab = t.key"
          @keydown="onTabKey($event, i)"
        >
          {{ t.label }}
        </a>
      </div>

      <section id="panel-day" role="tabpanel" aria-labelledby="tab-day" class="panel" :class="{ 'is-active': tab === 'day' }">
        <h2 class="panel-h">The day</h2>
        <div class="card">
          <template v-for="d in dayDates" :key="d">
            <p v-if="dayDates.length > 1" class="mb-2 mt-1 text-sm font-bold text-theme-muted">{{ day(d, true) }}</p>
            <ul class="space-y-3">
              <li v-for="(s, i) in stops.filter(x => x.date === d)" :key="`${s.date}-${s.product}-${i}`" class="flex items-start gap-3 text-sm">
                <b class="w-11 shrink-0 tabular-nums">{{ s.time }}</b>
                <span class="min-w-0 flex-1">{{ s.label }}<span v-if="s.place" class="block text-[0.8125rem] text-theme-muted">{{ s.place }}</span><span v-if="weatherOf(s)" class="wx-pill" :class="{ 'is-wet': weatherOf(s)!.over }">{{ forecastWords(weatherOf(s)!) }}</span></span>
                <span v-if="lineStatus(s)" class="pill" :class="`is-${lineStatus(s)}`">{{ LINE[lineStatus(s)!] ?? lineStatus(s) }}</span>
              </li>
            </ul>
          </template>
          <div v-if="arrivals.length" class="mt-4 text-sm">
            <p class="font-bold">{{ arrivals.length === 1 ? 'Your airport pick-up' : 'Your airport pick-ups' }}</p>
            <p v-for="(a, i) in arrivals" :key="i" class="mt-0.5">{{ dayDates.length > 1 ? `${day(a.date, true)}: ` : '' }}{{ a.words }}</p>
            <p class="mt-0.5 text-[0.8125rem] text-theme-muted">Your driver tracks the flight. If it changes, use Help to tell your host.</p>
          </div>
          <div v-if="departures.length" class="mt-4 text-sm">
            <p class="font-bold">Your drive to the airport</p>
            <p v-for="(a, i) in departures" :key="i" class="mt-0.5"><template v-if="a.car">{{ dayDates.length > 1 ? `${day(a.date, true)}, the` : 'The' }} car leaves at <b>{{ a.car }}</b>. </template>{{ a.words }}</p>
            <p class="mt-0.5 text-[0.8125rem] text-theme-muted">If your flight changes, use Help to tell your host.</p>
          </div>
          <p v-if="meet" class="mt-4 text-sm"><b>{{ meet.pickup ? `Pick-up at ${meet.time}` : `Meet ${meet.time}` }}</b><template v-if="meet.place"> at {{ meet.place }}</template></p>
          <!-- The gate where the day starts, as it is now (#1307): on the day the Now card has it -->
          <GateCard v-if="meet?.gate && !liveOn" :gate="meet.gate.view" class="mt-3">
            <button type="button" :disabled="!ready" @click="gateOpen = true">Show the gate</button>
            <a :href="directions(meet.place ?? '', meet.at)">Directions<span class="sr-only"> (opens maps)</span></a>
          </GateCard>
          <LazyGateSheet v-if="gateOpen && meet?.gate" :gate="meet.gate.view" :link="meet.gate.path" @close="gateOpen = false" />
          <div v-if="trip" class="mt-3 flex flex-wrap gap-2">
            <a v-if="meet?.place && !meet.gate" :href="directions(meet.place, meet.at)" target="_blank" rel="noopener" class="chip">Directions</a>
            <!-- Where the car finds them (#1307): their own gate, for their driver alone -->
            <NuxtLink v-if="ownGate" :to="ownGate" class="chip">Pin my gate for the driver</NuxtLink>
            <button type="button" class="chip" :disabled="!ready" @click="addToCalendar">Add to my calendar</button>
          </div>
          <p class="mt-3 text-[0.8125rem] text-theme-muted">Times are the plan, in Ghana time (GMT); each partner confirms theirs.<template v-if="clockNote"> {{ clockNote }}</template></p>
          <LazyPushReminders v-if="remindable" :code="v.code" :token="token" :days="v.reminderDays" />
        </div>
      </section>
    </div>

    <div class="hub-side">
      <section id="panel-pay" role="tabpanel" aria-labelledby="tab-pay" class="panel" :class="{ 'is-active': tab === 'pay' }">
        <h2 class="panel-h">Pay</h2>
        <div class="card space-y-1 text-sm">
          <!-- The bill (#549, D215): each stop and its price, any money off, the total, and the taxes inside it -->
          <template v-if="v.totalPesewas != null && (billLines.length > 1 || billLines.some(l => l.nightRates?.length))">
            <p v-for="(l, i) in billLines" :key="`${l.product}-${i}`" class="row"><span>{{ l.label }}<template v-if="l.unitLabel"> · {{ l.unitLabel }}</template><template v-if="nightRateWords(l.nightRates, cedis)"> ({{ nightRateWords(l.nightRates, cedis) }})</template></span><span>{{ cedis(l.amountPesewas) }}</span></p>
          </template>
          <template v-if="v.totalPesewas != null && v.discountPesewas">
            <p v-if="billLines.length <= 1 && !billLines.some(l => l.nightRates?.length)" class="row"><span>{{ v.nights ? 'Your trip' : 'Your day' }}</span><span>{{ cedis(v.totalPesewas + v.discountPesewas) }}</span></p>
            <p v-if="v.discountPesewas > (v.organiserRewardPesewas ?? 0)" class="row"><span>{{ v.promoCode ? `Code ${v.promoCode}` : 'Your link\'s offer' }}</span><span>−{{ cedis(v.discountPesewas - (v.organiserRewardPesewas ?? 0)) }}</span></p>
            <p v-if="v.organiserRewardPesewas" class="row"><span>The organiser's place</span><span>−{{ cedis(v.organiserRewardPesewas) }}</span></p>
            <p v-if="v.foundingAsks" class="text-sm">As a founding guest: {{ v.foundingAsks }}</p>
          </template>
          <p v-if="v.totalPesewas != null" class="row"><span>Total</span><b>{{ cedis(v.totalPesewas) }}</b></p>
          <p v-else class="row"><span>Total</span><span>Being priced</span></p>
          <TaxLines v-if="v.totalPesewas != null" :taxes="v.taxes" />
          <p v-if="v.netPesewas" class="row"><span>Paid</span><span>{{ cedis(v.netPesewas) }}</span></p>
          <p v-if="v.onCredit && v.onItsWayPesewas" class="row text-theme-muted"><span>On its way back</span><span>{{ cedis(v.onItsWayPesewas) }}</span></p>
          <p v-if="v.refundedPesewas" class="row text-theme-muted"><span>Refunded</span><span>{{ cedis(v.refundedPesewas) }}</span></p>
          <p v-if="v.cancelCharge" class="row"><span>Cancellation charge</span><b>{{ cedis(v.cancelCharge.chargePesewas) }}</b></p>
          <p v-if="left && (v.paidPesewas || v.cancelCharge)" class="row"><span><b>Left to pay</b><template v-if="v.balanceDueDate">, by {{ day(v.balanceDueDate) }}</template></span><b>{{ cedis(left) }}</b></p>
          <TermsAgree v-if="canPay && next.action !== 'pay' && needsTerms" ref="tickPanel" v-model="agreed" id-for="agree-panel" :terms="terms" :own="ownTerms" :seller="seller" :problem="termsProblem" :disabled="!ready" />
          <button v-if="canPay && next.action !== 'pay'" type="button" class="btn is-main mt-3 w-full" :disabled="paying || !ready" @click="pay('panel')">{{ payLabel }}</button>
          <LazyGiftCardPay v-if="canPay && next.action !== 'pay' && v.giftCards && !v.cancelCharge" hydrate-on-visible :code="v.code" :token="token" :needs-terms="needsTerms" :agreed="agreed" :disabled="paying || !ready" @paid="refresh()" @want-terms="askTerms" />
          <p v-if="payProblem && payFrom === 'panel'" class="mt-2 text-sm font-semibold text-ds-danger" role="alert">{{ payProblem }}</p>
          <ul v-if="v.payments.some(p => p.status === 'success')" class="mt-3 space-y-1 border-t border-theme-border pt-3 text-[0.8125rem]">
            <li v-for="p in v.payments.filter(x => x.status === 'success')" :key="p.reference" class="row">
              <span>{{ PURPOSE[p.purpose] ?? 'Payment' }}{{ p.giftCard ? ' by gift card' : '' }} · {{ p.reference }}</span><span>{{ cedis(p.amountPesewas) }}<template v-if="p.paidAt"> · {{ day(p.paidAt.slice(0, 10)) }}</template></span>
            </li>
          </ul>
          <p v-if="cardTaxed && v.taxes" class="mt-2 text-[0.8125rem] text-theme-muted">{{ cedis(cardTaxed) }} of it was paid by a gift card whose taxes were charged when the card was bought, so they aren't charged again.</p>
          <!-- A company's invoice (#63, D224): the PDF, with this page's own token -->
          <p v-if="v.invoice" class="mt-3 border-t border-theme-border pt-3 text-[0.8125rem]"><a :href="`/api/bookings/${v.code}/invoice?token=${encodeURIComponent(token)}`" class="underline" download>Invoice {{ v.invoice }} (PDF)</a></p>
          <p class="mt-2 text-[0.8125rem] text-theme-muted">Receipts to download come later.</p>
        </div>
      </section>

      <section id="panel-group" role="tabpanel" aria-labelledby="tab-group" class="panel" :class="{ 'is-active': tab === 'group' }">
        <h2 class="panel-h">Group</h2>
        <div class="card text-sm">
          <p><b>{{ v.guests === 1 ? '1 person' : `${v.guests} people` }}</b> on this booking.</p>
          <PlanWithGroup v-if="TRIP_STATUSES.has(v.status) && !v.surprise" :code="v.code" :token="token" class="mt-3" />
          <p v-else class="mt-1 text-theme-muted">Once you're booked, you can send the trip to your group from here.</p>
          <p class="mt-2 text-[0.8125rem] text-theme-muted">Names and split payments come with group trips.</p>
        </div>
        <!-- People around (#935, D387): the way in, only where it's offered -->
        <NuxtLink v-if="v.around" :to="{ path: `/around/${v.code}`, query: { token } }" class="card mt-3 block text-sm">
          <b class="block text-base">{{ v.around.waiting ? `${v.around.waiting === 1 ? 'Someone wants' : `${v.around.waiting} people want`} to join your table` : v.around.unread ? `${v.around.unread} new ${v.around.unread === 1 ? 'message' : 'messages'} in People around` : 'People around' }}</b>
          <span class="underline">{{ v.around.waiting ? 'Say yes, or not this time' : v.around.unread ? 'Read and answer' : v.around.on ? 'See what others are up for' : v.around.chats ? 'Your chats, closed now' : 'Meet others on a trip nearby. It\'s off until you turn it on.' }}</span>
        </NuxtLink>
        <!-- Not on a quiet occasion's page (#1006): the code is still theirs, and shows on their other bookings -->
        <LazyReferralShare v-if="v.referral && !quiet" hydrate-on-visible :referral="v.referral" class="mt-3" />
      </section>

      <section id="panel-help" role="tabpanel" aria-labelledby="tab-help" class="panel" :class="{ 'is-active': tab === 'help' }">
        <h2 class="panel-h">Help</h2>
        <div class="card text-sm">
          <p>Questions about your trip? A person answers on WhatsApp.</p>
          <a v-if="ask" :href="ask" target="_blank" rel="noopener" class="btn is-quiet mt-3 w-full">Ask a person on WhatsApp<span class="sr-only"> (opens WhatsApp)</span></a>
          <p class="mt-2 text-[0.8125rem] text-theme-muted">Updates about your trip will come on WhatsApp too, once they're switched on.</p>
          <p class="mt-3 text-[0.8125rem]">{{ terms ? `${terms} ` : '' }}<NuxtLink to="/terms" class="font-semibold underline underline-offset-2">Booking terms</NuxtLink>. Sold by {{ seller }}; each partner runs their part.</p>
          <p class="mt-2 text-[0.8125rem] text-theme-muted">Keep this page's link to yourself: it's how you get back to your trip.</p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.hub { max-width: 36rem; padding-top: 1.25rem; }
/* The pass itself, its notches and perforation: DsTicket (#1072) */
.pass { --tk-fill: var(--theme-accent); --tk-perf: currentColor; --tk-stub: 7.5rem; --tk-radius: var(--ds-radius-xl); --tk-notch: 9px; color: var(--theme-accent-ink); }
.pass-main { padding: 1rem 1rem 1.125rem; }
.pass-stub { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.875rem 0.75rem; font-size: 0.8125rem; }
.stub-label { display: block; font-size: 0.6875rem; }
.next { padding: 1rem; border: 2px solid var(--theme-accent); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--ds-ink); }
.next-label { font-size: 0.75rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
.tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.25rem; padding: 0.25rem; border-radius: 999px; background: var(--ds-surface-muted); }
.tab { display: flex; align-items: center; justify-content: center; min-height: 2.75rem; border-radius: 999px; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.tab[aria-selected="true"] { background: var(--ds-surface-raised); font-weight: 800; box-shadow: 0 1px 4px rgb(0 0 0 / 0.08); }
.tab:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.panel { margin-top: 0.75rem; }
.panel-h { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.card { padding: 1rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); background: var(--theme-surface, var(--ds-surface-raised)); }
.row { display: flex; justify-content: space-between; gap: 0.75rem; }
.pill { flex: none; padding: 0.125rem 0.625rem; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.75rem; font-weight: 700; }
.pill.is-accepted { background: var(--ds-calm); color: var(--ds-success); }
.pill.is-held { background: var(--ds-surface-tint); color: var(--ds-warning); }
.chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.btn { display: flex; align-items: center; justify-content: center; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-size: 1rem; font-weight: 800; }
.btn.is-main { background: var(--theme-accent); color: var(--theme-accent-ink); }
.btn.is-main:disabled { opacity: 0.7; }
.btn.is-quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); font-size: 0.9375rem; }

/* Phones and tablets: one panel at a time under the tabs */
@media (max-width: 1023px) {
  .panel:not(.is-active) { display: none; }
  /* Before the script: a tapped tab's panel shows instead of the first one */
  .hub:has(.panel:target) .panel.is-active:not(:target) { display: none; }
  .hub .panel:target { display: block; }
}
/* Laptops: two columns, every panel showing, no tabs (C) */
@media (min-width: 1024px) {
  .hub { display: grid; max-width: 68rem; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 1.5rem; align-items: start; }
  .tabs { display: none; }
  .panel-h { position: static; width: auto; height: auto; overflow: visible; clip: auto; margin: 1.25rem 0 0.5rem; font-size: 1.0625rem; font-weight: 800; white-space: normal; }
  .hub-side .panel:first-child { margin-top: 0; }
  .hub-side .panel:first-child .panel-h { margin-top: 0; }
}
.wx-pill { display: inline-block; margin-top: 0.25rem; padding: 1px 8px; border-radius: 999px; background: var(--ds-calm); color: var(--ds-ink); font-size: 0.75rem; font-weight: 700; }
.wx-pill.is-wet { background: var(--ds-surface-tint); color: var(--ds-warning); }
.surprise-note { padding: 0.75rem 1rem; border-radius: 18px; background: var(--ds-surface-tint); color: var(--ds-ink); font-size: 0.875rem; font-weight: 700; }
</style>
