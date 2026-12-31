<script setup lang="ts">
/**
 * The planner (#111, D40): the day against the sky, shaped by the guest.
 * A boarding pass holds the occasion, the date and the group; the day runs
 * down a sky from dawn to dusk with each stop at its hour (layoutDay), the
 * drives, free time and the time home. Shape it: hold a stop's grip and
 * drag it to a new time, tap a stop for earlier, later, swap or remove, tap
 * free time to fill it, or say it ("move lunch to 3pm", "skip the cruise").
 * A meter keeps the total from the quote engine (POST /api/plan/quote, D39),
 * the only source of prices; a shaped day sends its own stops. The plan is
 * saved on the phone (usePlanStore). docs/code/27-planner.md
 */
import { COMPANY_LINK_FORGOTTEN, companyToken, forgetCompanyLink } from '../../../../../booking/shared/utils/companyLink'
import type { GuestTaxes } from '../../../../shared/utils/tax'
import type { SavedPlan } from '../../../composables/usePlanStore'
import type { NearFrom } from '../../../../shared/utils/nearYou'
import type { Arrival } from '../../../../shared/utils/pickup'
import type { GroupView } from '../../../../../groups/app/composables/useGroup'
import { sameRooms } from '../../../../shared/utils/staySuggest'
import { wishChange } from '../../../../../groups/shared/utils/groupPlan'

definePageMeta({ layout: 'guest', auth: false })

interface BundleStop {
  product: string
  label: string
  booking?: string
  kind: StopKind | null
  partnerName: string | null
  partnerSlug: string | null
  guestPricePesewas: number | null
  priceBasis: string | null
  durationMinutes: number | null
  /** Where a published stop is, and the town (#1270) */
  place?: { lat: number, lng: number } | null
  town?: string | null
}
interface ThemePage {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  groupSize: { min: number, max: number } | null
  /** The weekday its plans start on, 0 Sunday to 6 Saturday (#679) */
  startDay: number
  bundle: BundleStop[]
  tokens: ThemeTokens
  content: { tagline?: string, nights?: number }
}
interface Option {
  slug: string
  name: string
  kind: StopKind | null
  partnerName: string
  guestPricePesewas: number | null
  /** A stay whose weekend or peak nights cost more (#209) */
  priceFrom?: boolean
  priceBasis: string
  durationMinutes: number | null
  maxGuests?: number | null
  included?: string[]
  excluded?: string[]
  photo?: { src: string, alt: string, credit?: string } | null
  /** Every photo, for the stop sheet's gallery (#228) */
  photos?: Array<{ src: string, alt: string, credit?: string }>
  /** Where to meet, for directions and the calendar (#96) */
  meetingPoint?: string | null
  meetAt?: MapPin | null
  /** Where it happens, for the drive from the airport (#540) */
  place?: { lat: number, lng: number } | null
  town?: string | null
  /** An airport pick-up (#540, D262): big bags a car and children's seats */
  pickup?: { bagsPerCar: number, childSeats: number | null, waitMinutes: number } | null
  /** An airport drop-off for the flight home (#644, D298) */
  dropoff?: { bagsPerCar: number, childSeats: number | null, leadMinutes: number } | null
  /** The ride it is one vehicle for (#1083) */
  ride?: string
  vehicle?: string
}
interface QuoteResponse extends Quote { theme: string, /** A ride's vehicles, by stop (#1083) */ vehicles?: Record<string, Array<{ product: string, name: string, words: string, amountPesewas: number | null, why: string | null, lowest?: true }>>, currency: 'GHS', /** The host prices it first, so booking asks (#674); and its own group size */ hostPrices?: boolean, quoteAboveGuests?: number, /** Booking through a company's link (#585, D256) */ company?: { name: string, carded: boolean } | null, /** The taxes in the total, as guests may see them (#549, D215) */ taxes?: GuestTaxes | null, policy?: { slug: string, name: string, depositPercent: number, balanceDaysBefore: number | null, refundTiers?: Array<{ minDaysBefore: number, refundPercent: number }>, cancellation?: string | null } | null, ownTerms?: Array<{ product: string, label: string, refundTiers: Array<{ minDaysBefore: number, refundPercent: number }> }> }
type PlanStop = {
  product: string
  label: string
  at?: string
  /** day of a trip with nights, 0 = arrival (#201) */
  day?: number
  /** How many of the group stay here, when units are put together (#207) */
  guests?: number
  /** A stay I picked (#207): it changes with the group, the dates, the spend and the feel until the guest picks one */
  auto?: boolean
  /** An airport pick-up's arrivals (#540, D262): each its own stop, flight and car */
  arrivals?: Arrival[]
  /** The guest picked this vehicle (#1083, D419): without it, the lowest price is */
  chosen?: true
}
/** A stay that fits the trip (GET /api/stays/suggest, #207); amounts from the quote engine */
interface StayPickOut { slug: string, name: string, partnerName: string, photo: Option['photo'], place?: Option['place'], town?: string | null, sleeps: number | null, rooms: number, guests: number, amountPesewas: number | null, unitLabel: string, availability: string }
interface StayOptionOut { key: string, sleeps: number, why: string[], totalPesewas: number | null, /** At the company's price (#641) */ agreed?: boolean, picks: StayPickOut[], tight?: boolean, roomier?: { key: string, names: string[], morePesewas: number } | null }

const route = useRoute()
const directions = useDirections()
const slug = computed(() => occasionAt(String(route.params.theme)))
/** Build your own (#111): an empty day with the mood set, planned under this occasion; kept apart from its own plan on the phone */
const own = readOwn(route.query.own)
const storeKey = computed(() => own ? `${slug.value}:own` : slug.value)
const together = route.query.together === '1'
const ideasLink = computed(() => `${planPath(slug.value)}/ideas${own ? `?own=${own}${route.query.together ? '&together=1' : ''}` : ''}`)
const config = useRuntimeConfig().public
const appName = useSiteBrand().name

/* System → Planner's rules (#661, D275) come with the occasion, in one wait: the day's times, travel, pick-ups, the deck's size */
/* A link that names its stops (#808, D346): what they are comes with the page too, so the server draws the link's day, not the occasion's first */
const link = readPlanLink(route.query)
const linkedKey = link ? `plan-link:${[link.stay, ...link.stops.map(s => s.product)].join()}` : 'plan-link'
const [{ data: theme, error }, plannerRules, { data: linked }] = await Promise.all([
  useFetch<ThemePage>(() => `/api/themes/${slug.value}`),
  usePlannerRules(),
  useAsyncData<{ read: boolean, list: Option[] }>(linkedKey, async () => {
    if (!link) return { read: false, list: [] }
    const named = new Set([link.stay, ...link.stops.map(s => s.product)])
    const all = await $fetch<Option[]>('/api/experiences').catch(() => null)
    // And the drives to and from the airport: a day with a pick-up offers the flight home above it
    return { read: !!all, list: (all ?? []).filter(o => named.has(o.slug) || o.pickup || o.dropoff) }
  }, { default: () => ({ read: false, list: [] }) })
])
if (error.value || !theme.value) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const t = computed(() => theme.value!)
usePageManifest(() => appAddress())
useThemeSkin(computed(() => theme.value ? { slug: theme.value.slug, tokens: theme.value.tokens } : null))
const bookable = computed(() => t.value.status === 'bookable' && t.value.bundle.length > 0)
/* The chat start and an own day's name (#111): see "The chat start" below */
const chatting = ref(route.query.chat === '1' && bookable.value)
const ownName = ref<string | null>(null)
/* Everything else on offer, for swaps and adding: a link's day has what it needs already, so then it waits until the page is idle (#808) */
const { data: options, execute: loadOptions } = useFetch<Option[]>('/api/experiences', { server: false, lazy: true, immediate: !linked.value.read, default: () => linked.value.list })
if (import.meta.client && linked.value.read) onNuxtReady(() => { void loadOptions() })

/* The plan: when, how many, and which stops */
/** Today and the first and last days people can book, true while the page stays open: past midnight, or the hour same-day bookings close (#863, D374) */
const { today, earliest, latest } = useBookableDays()
const todayIso = () => today.value
/** The quote engine plans as far ahead as System → Bookings says (#170, #657; 548 days by default) */
const latestIso = () => latest.value
/** The first day people can book from (#858, D350): today by default; the tiles, the calendar and a day from the address or a shared plan all keep to it */
const earliestIso = () => earliest.value
/** Days from today to it, as the When tiles count */
const earliestIn = () => Math.round((Date.parse(earliest.value) - Date.parse(today.value)) / 86_400_000)
const minGuests = computed(() => t.value.groupSize?.min ?? 1)
/** The occasion's own largest; more on an approved organiser's phone (D418), and never less than the group's plan has */
const { largest: maxGuests, make: makeRoom } = useLargestGroup(() => t.value.groupSize?.max ?? 50)
/* Each occasion starts on its own day (#167), set in System → Themes (#679) */
// The day I'd suggest, never one before the first that can be booked: nobody chose it, so there's nothing to say about it (#863)
const suggestedDay = defaultStartDate(t.value.startDay, todayIso())
const date = ref(suggestedDay < earliestIso() ? earliestIso() : suggestedDay)
const guests = ref(Math.min(Math.max(2, minGuests.value), maxGuests.value))
const setGuests = (n: number) => { guests.value = Math.min(Math.max(n, minGuests.value), maxGuests.value) }
const niceDate = computed(() => formatDate(new Date(`${date.value}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }))
const longDate = computed(() => formatDate(new Date(`${date.value}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }))
/** The long date of a day of the trip, e.g. "Sunday 13 December" (#201) */
const longDateOf = (days: number) => formatDate(new Date(Date.parse(`${date.value}T00:00:00Z`) + days * 86_400_000), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
/** The date `days` after the first day, e.g. the day you leave (#173) */
const dateAfter = (days: number) => {
  const d = new Date(`${date.value}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return formatDate(d, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}
/** Nights at the stay (#173): the occasion's own number to start, 1 to 14 */
const nights = ref(Math.min(Math.max(Math.round(t.value.content.nights ?? 1), 1), 14))
const setNights = (n: number) => {
  nights.value = Math.min(Math.max(n, 1), 14)
  // A stop on a day the trip no longer has moves to the day you leave (#201)
  if (stops.value.some(s => (s.day ?? 0) > nights.value)) stops.value = stops.value.map(s => (s.day ?? 0) > nights.value ? { ...s, day: nights.value } : s)
  // An arrival on a day the trip no longer has lands on the last one (#540)
  // A flight home may be the morning after (#644)
  const latest = (a: Arrival) => nights.value + (a.out ? 1 : 0)
  if (stops.value.some(s => s.arrivals?.some(a => (a.day ?? 0) > latest(a)))) stops.value = stops.value.map(s => s.arrivals ? { ...s, arrivals: s.arrivals.map(a => (a.day ?? 0) > latest(a) ? { ...a, day: nights.value } : a) } : s)
}
/* What matters for the stay (#207): taps, never a form; tap again to clear */
type Spend = 'light' | 'middle' | 'treat'
type Feel = 'quiet' | 'lively'
const SPENDS: Array<{ key: Spend, label: string }> = [{ key: 'light', label: 'Light' }, { key: 'middle', label: 'Middle' }, { key: 'treat', label: 'A treat' }]
const FEELS: Array<{ key: Feel, label: string }> = [{ key: 'quiet', label: 'Quiet' }, { key: 'lively', label: 'Lively' }]
const spend = ref<Spend | null>(null)
const feel = ref<Feel | null>(null)
/** What the guest wants that I can't book yet, kept with the plan for their host (#175) */
const wishes = ref<Array<{ at: string, text: string }>>([])
/** Children and a cot, from When and who on a stay's page (#827, D354): wishes for the host, read before the address is cleared */
const fromDoor = whoWishes(whoFrom(route.query, 99))
/** Children coming, as the wishes say: stays for adults only aren't offered (#866, D375) */
const children = computed(() => childrenIn(wishes.value.map(w => w.text)))
/** Who was said to be coming (#957): everyone in the group, and the children and a cot among the wishes, as When and who does. Gives back how I say it, or null when nobody was named */
function setWho(said: SaidWho): string | null {
  if (!said.guests && !said.adults && said.children == null && !said.moreChildren && said.cot == null) return null
  const w = whoAfter(whoOnPlan(guests.value, wishes.value.map(x => x.text)), said)
  setGuests(w.guests)
  // The number said goes to the host, whatever this day has room for
  const next = wishesWithWho(wishes.value, w).slice(0, 10)
  if (JSON.stringify(next) !== JSON.stringify(wishes.value)) wishes.value = next
  const people = `${guests.value} ${guests.value === 1 ? 'person' : 'people'}`
  if (guests.value !== w.guests) return `${people} (this day takes ${minGuests.value === maxGuests.value ? maxGuests.value : `${minGuests.value} to ${maxGuests.value}`})`
  return w.children || w.cot ? whoWords({ adults: w.guests - w.children, children: w.children, cot: w.cot }) : people
}
/** The words from Tell me's sheet (#111, #827), read before the address is cleared */
const fromTellMe = typeof route.query.said === 'string' ? route.query.said.slice(0, 120).trim() : ''
/** What was said, with the day the sheet read in it (`on`, #1270): "a quiet weekend" names no date by itself */
const readTellMe = () => { const c = parsePlanChange(fromTellMe, todayIso()); return c.date || typeof route.query.on !== 'string' || !isIsoDate(route.query.on) ? c : { ...c, date: route.query.on } }

// The occasion's own stay is my pick until the guest picks one: I swap it for the stay that fits best (#207)
const ownDay = (): PlanStop[] => own ? [] : t.value.bundle.map(s => ({ product: s.product, label: s.label, ...(s.kind === 'stay_night' ? { auto: true } : {}) }))
const stops = ref<PlanStop[]>(ownDay())
/** Shaped by the guest: a stay or a vehicle I picked doesn't count */
const core = (list: PlanStop[]) => JSON.stringify(list.filter(s => !s.auto).map(s => [s, !s.chosen && rideOf(s.product)] as const).map(([s, ride]) => ({ product: ride || s.product, label: ride || s.label, at: s.at, day: s.day, guests: s.guests })))
const shaped = computed(() => core(stops.value) !== core(ownDay()))
const history = ref<PlanStop[][]>([])
function shape(next: PlanStop[], message: string) {
  history.value = [...history.value.slice(-9), stops.value]
  stops.value = next
  reply.value = message
}
function undo() {
  const last = history.value.at(-1)
  if (!last) return
  history.value = history.value.slice(0, -1)
  stops.value = last
  conciergeNew.value = []
  reply.value = 'Put back as it was.'
}
function startOver() {
  shape(ownDay(), own ? 'Cleared. Your day is empty again.' : `Back to the ${occasionNoun(t.value.name)} as I first laid it out.`)
}

/* Saved on the phone */
const store = usePlanStore()
const saved = ref(false)
/** No plan came from the phone, a group or a door (#540): a pick-up may start the day */
const freshPlan = ref(false)
/** They came back to a plan kept on this phone (#980): the app is offered */
const cameBack = ref(false)
const pocket = usePocket()
const planMood = computed(() => motionOf(slug.value, t.value.tokens))
/** Where the app opens on this plan; the plan itself is on the phone (usePlanStore) */
const pocketed = computed(() => ({ to: `${planPath(slug.value)}${own ? `?own=${own}` : ''}`, until: date.value }))
/** On iPhone the app starts empty, so its icon opens the plan as a link; `source=app` says a plan already kept there wins over it */
const appAddress = () => `${shareUrl().slice(location.origin.length)}${wishesQuery(wishes.value.map(w => w.text))}${own ? `&own=${own}` : ''}&source=app`
const ready = ref(false)
/*
 * Arriving from a stay's page (#196, D49) or a saved list (#229): ?stay=<slug>&with=<a,b@1>&date=&nights=&guests=
 * (or ?with= alone, for a day out with those things)
 * starts a fresh trip with that stay and the kept stops, then clears the address so
 * a reload keeps the guest's own changes. Unknown or unpublished slugs are dropped
 * by the quote engine (#168); amounts still come only from it. The link's day is
 * set as the page is made, on the server and the phone alike (#808): see `openLink`
 * after `reply`. A group's plan (?g=) comes first, so then it waits.
 */
let linkOpen = false
function openLink(list: Option[]): boolean {
  if (!link) return false
  const { stay } = link
  const label = (slugOf: string) => list.find(o => o.slug === slugOf)?.name ?? t.value.bundle.find(b => b.product === slugOf)?.label ?? null
  const next = [...link.stops, ...(stay ? [{ product: stay, day: 0 }] : [])].map(x => ({ product: x.product, label: label(x.product), ...(x.day ? { day: x.day } : {}) })).filter((x): x is PlanStop => !!x.label)
    // Two vehicles of one ride are one ride (#1083): the first
    .filter((x, i, all) => { const ride = (y: PlanStop) => list.find(o => o.slug === y.product)?.ride ?? y.product; return all.findIndex(y => ride(y) === ride(x)) === i })
  // A saved list can send things to do without a stay (#229): a day out with them
  if (stay ? !next.some(x => x.product === stay) : !next.length) return false
  if (link.date && isIsoDate(link.date) && link.date >= earliestIso() && link.date <= latestIso()) date.value = link.date
  if (link.guests) setGuests(link.guests)
  // An airport pick-up or drop-off opens with its flight to fill in, as it does when it's added (#540, #644)
  stops.value = next.map((x) => {
    // Whoever sent it, or tapped it on its page, chose that vehicle (#1083)
    const s: PlanStop = { ...x, chosen: true }
    const o = list.find(x => x.slug === s.product)
    return o?.pickup || o?.dropoff ? { ...s, arrivals: startingFlights(!!o.dropoff) } : s
  })
  if (link.nights) setNights(link.nights)
  const others = next.filter(x => x.product !== stay).map(x => lc(x.label))
  const plus = others.length > 1 ? `${others.slice(0, -1).join(', ')} and ${others.at(-1)}` : others[0]
  reply.value = stay
    ? `Here's your trip: ${lc(next.find(x => x.product === stay)!.label)}${plus ? `, plus ${plus}` : ''}. Shape it however you like.`
    : `Here's your day: ${plus}. Shape it however you like.`
  linkOpen = true
  return true
}
async function fromStaysDoor(): Promise<boolean> {
  if (!link) return false
  // Drawn with the page already, unless its stops couldn't be read then or a group's plan came first
  if (!linkOpen && !openLink(options.value?.length ? options.value : await $fetch<Option[]>('/api/experiences').catch(() => [] as Option[]))) return false
  // A pause for the phone, as reading a saved plan gives it, before the prices and the saving start
  await new Promise(resolve => setTimeout(resolve))
  // Once the page is idle: a route change in the same moment as hydration and the first prices kept a phone busy for half a second (#808)
  const router = useRouter()
  const opened = router.currentRoute.value.fullPath
  onNuxtReady(() => { if (router.currentRoute.value.fullPath === opened) void navigateTo({ path: route.path, query: own ? { own } : {} }, { replace: true }) })
  return true
}

function wentOffline() {
  offline.value = true
}
function backOnline() {
  offline.value = false
  // Price the plan again the moment the signal is back, with no tap (#255)
  if (ready.value && (quoteError.value || !quote.value)) requote()
  // The stays that fit may have failed to load, or be priced as usual, while there was no signal (#641)
  if (ready.value) suggest()
}
/* The company's link was forgotten, here or while booking (#641): the stays, and once the sheet has it, the total, go back to the usual prices */
function linkForgotten() {
  suggest()
  if (bookOpen.value) requote()
}
onBeforeUnmount(() => {
  window.removeEventListener('offline', wentOffline)
  window.removeEventListener('online', backOnline)
  window.removeEventListener(COMPANY_LINK_FORGOTTEN, linkForgotten)
})

/*
 * A shared plan (#99, D160): ?g=<code> opens the group's plan for an
 * organiser to change or book. It comes from the server, is never saved on
 * the phone, and "Save for the group" sends it back with the plan's revision,
 * so a change someone else made meanwhile isn't overwritten.
 */
const groupCode = ref<string | null>(null)
const groupRev = ref(0)
const groupSaving = ref(false)
const groupNote = ref<string | null>(null)
const groupStart = ref(false)
/** How many are on the group's list of who's coming (#100, D176): the size can't go below it, and each stop's count follows their choices */
const groupNamed = ref(0)
/** The flights members gave on the shared plan, for the organisers (#644, D298): the pick-up and the drop-off start with them */
const groupFlights = ref<{ in: Arrival[], out: Arrival[] }>({ in: [], out: [] })
/** What a pick-up or a drop-off starts with: the group's own flights, else everyone on one */
function startingFlights(out: boolean): Arrival[] {
  const given = groupFlights.value[out ? 'out' : 'in']
  if (!given.length) return [out ? firstDeparture(guests.value) : firstArrival(guests.value)]
  const r = plannerRules.value.pickup
  const { arrivals, left, bagsLeft } = flightsTogether(given, { guests: guests.value, max: r.maxArrivals, maxBags: r.maxBags })
  if (left) groupNote.value = `${left === 1 ? '1 person' : `${left} people`} with a flight ${out ? 'home' : 'in'} didn't fit: check the group's size and each flight's people.`
  else if (bagsLeft) groupNote.value = `${bagsLeft} big bags are more than one flight takes here: use Ask a person at the top for them.`
  return arrivals
}
/** The stops the group's plan has as saved: booking takes those (D177) */
const groupSaved = ref<string[]>([])
/** Its wishes for the host as saved (#868, D377), to see whether this page changed them */
const groupWishes = ref<Array<{ at: string, text: string }>>([])
/** Everyone's flights on the trip's dates. One the dates no longer take in is the member's to put right: the shared plan tells them and the organisers */
function flightsGiven(v: { flights: GroupView['flights'] }): { in: Arrival[], out: Arrival[] } {
  const given = (way: 'in' | 'out') => (v.flights?.all ?? []).flatMap((f): Arrival[] => f[way] && f[way]!.day != null ? [{ flight: f[way]!.flight, at: f[way]!.at, day: f[way]!.day!, people: f[way]!.people, childSeats: f[way]!.childSeats, bags: f[way]!.bags, ...(way === 'out' ? { out: true as const } : {}) }] : [])
  return { in: given('in'), out: given('out') }
}
async function fromGroup(): Promise<SavedPlan | null> {
  const g = typeof route.query.g === 'string' && GROUP_CODE.test(route.query.g) ? route.query.g : null
  if (!g || !readGroupToken(g)) return null
  const v = await useGroupApi(g).get().catch(() => null)
  // A trip already past can't be changed here: the planner would put a fresh day in its place
  if (!v || 'same' in v || !v.me?.organiser || v.theme !== slug.value || v.plan.date < todayIso()) return null
  groupCode.value = g
  groupRev.value = v.planRev
  groupNamed.value = v.roster?.length ?? 0
  groupFlights.value = flightsGiven(v)
  groupSaved.value = v.plan.stops.map(x => x.product)
  // The planner's own counts, not the list's (D176): the server works those out again on save
  groupWishes.value = v.wishes ?? []
  return { ...(v.plannerPlan ?? v.plan), wishes: v.wishes ?? [], savedAt: '' } as SavedPlan
}
async function saveForGroup() {
  if (!groupCode.value) return
  groupSaving.value = true
  groupNote.value = null
  try {
    await useGroupApi(groupCode.value).act({ do: 'plan', version: groupRev.value, wishes: wishChange(groupWishes.value, wishes.value), plan: { theme: slug.value, name: ownName.value ?? undefined, date: date.value, guests: guests.value, nights: hasStay.value ? nights.value : undefined, stops: stops.value } })
    await navigateTo(`/g/${groupCode.value}`)
  }
  catch (e) {
    groupNote.value = groupError(e)
  }
  finally {
    groupSaving.value = false
  }
}
const groupPlanBody = () => ({ theme: slug.value, name: ownName.value ?? undefined, date: date.value, guests: guests.value, nights: hasStay.value ? nights.value : undefined, stops: stops.value })
const groupStarted = (r: { code: string }) => navigateTo(`/g/${r.code}`)
/* From Home's "Going with friends?" (#1131): Plan it together opens by itself, once, when the day has its stops; a day of their own built from nothing has two by then */
if (together && !route.query.g) watch(() => ready.value && !chatting.value && bookable.value && stops.value.length >= (own ? 2 : 1), () => {
  groupStart.value = true
  void navigateTo({ path: route.path, query: own ? { own } : {} }, { replace: true })
}, { once: true })

onMounted(async () => {
  // An organiser's own link (#892, D418): the page was drawn with the occasion's largest group
  if (linkOpen && link?.guests && link.guests > guests.value) setGuests(link.guests)
  offline.value = !navigator.onLine
  window.addEventListener('offline', wentOffline)
  window.addEventListener('online', backOnline)
  window.addEventListener(COMPANY_LINK_FORGOTTEN, linkForgotten)
  const fromApp = route.query.source === 'app'
  const openedAt = route.fullPath
  // The iPhone app's icon keeps opening this plan's link (#980): once a trip is booked in the app, it goes there
  const trip = fromApp ? pocket.read() : null
  if (trip?.to.startsWith('/booking/')) return location.replace(trip.to)
  const fromG = await fromGroup()
  if (fromG) makeRoom(fromG.guests)
  const inPhone = fromApp && !fromG ? await store.load(storeKey.value) : null
  const later = !!inPhone && inPhone.date >= todayIso()
  if (later) {
    // The link's stops and what I said about them were drawn with the page: the plan kept since has its own, or the occasion's again
    reply.value = null
    if (!inPhone.stops?.length) stops.value = ownDay()
  }
  if (fromApp) onNuxtReady(() => { void pocket.keepPage(openedAt) })
  const door = fromG || later ? false : await fromStaysDoor()
  // No time of day: they are for the whole stay, and come first
  if (door && fromDoor.length) wishes.value = fromDoor.map(text => ({ at: '', text }))
  const p = fromG ?? (door ? null : await store.load(storeKey.value))
  // Nothing on the phone and no door: a fresh plan, where a pick-up can start the day (#540)
  freshPlan.value = !fromG && !door && !(p && p.date >= todayIso())
  // The chat start (#111) is for a fresh plan: a plan already on the phone opens on the sky
  // Words from Tell me aren't lost to it (#827, D351): their day and number go on the saved plan, and I say which it is
  const told = chatting.value && fromTellMe ? readTellMe() : null
  // An occasion's plan nobody has shaped yet holds nothing to go back to
  const kept = !!p && (!!p.stops?.length || (!own && !(told && !p.wishes?.length)))
  if (chatting.value && kept) endChat(false)
  cameBack.value = kept && !fromG && !!p?.stops?.length && p.date >= todayIso()
  if (p && p.date >= todayIso() && !chatting.value) {
    if (typeof p.name === 'string') ownName.value = dayName(p.name)
    date.value = p.date
    setGuests(p.guests)
    const keptStops = Array.isArray(p.stops) ? p.stops.filter((s): s is PlanStop => !!s && typeof s === 'object' && typeof s.product === 'string' && typeof s.label === 'string') : []
    if (keptStops.length) stops.value = keptStops.map(s => ({ product: s.product, label: s.label, ...(s.chosen === true || fromG ? { chosen: true as const } : {}), ...(typeof s.at === 'string' && /^\d{2}:\d{2}$/.test(s.at) ? { at: s.at } : {}), ...(Number.isInteger(s.day) && s.day! > 0 && s.day! <= 30 ? { day: s.day } : {}), ...(Number.isInteger(s.guests) && s.guests! > 0 && s.guests! <= 200 ? { guests: s.guests } : {}), ...(s.auto === true ? { auto: true } : {}), ...pickupFrom(s.arrivals, p.guests, p.nights) }))
    if (p.spend && SPENDS.some(x => x.key === p.spend)) spend.value = p.spend
    if (p.feel && FEELS.some(x => x.key === p.feel)) feel.value = p.feel
    if (typeof p.nights === 'number') setNights(p.nights)
    // None saved: none, or the children Tell me's words put there as the page was made would be counted twice (#957)
    wishes.value = (Array.isArray(p.wishes) ? p.wishes : []).filter(w => w && typeof w.text === 'string' && typeof w.at === 'string').slice(0, 10).map(w => ({ at: w.at.slice(0, 5), text: w.text.slice(0, 200) }))
    // A day kept on this phone that has closed since (#863), before anything is said about it
    const moved = dayGone()
    if (told) {
      if (told.date && told.date >= earliestIso() && told.date <= latestIso()) date.value = told.date
      const who = setWho(told)
      reply.value = `You told me "${fromTellMe}". This is the day you already started${told.date || who ? `, now for ${niceDate.value} and ${who && children.value ? who : `${guests.value} of you`}` : ''}. Shape it, or tap ${own ? 'Clear my day' : 'Start over'} for a fresh one.${moved && !told.date ? ` ${moved}` : ''}`
    }
  }
  dayGone()
  ready.value = true
  try {
    hintOpen.value = !localStorage.getItem(HINT_KEY)
  }
  catch {
    hintOpen.value = false
  }
})

/* Prices: only ever from the quote engine */
const quote = ref<QuoteResponse | null>(null)
// What the running total includes (#568, D215): one short line in the dock, while a tax is on
const included = computed(() => taxesIncluded(quote.value?.taxes))
const pricing = ref(false)
const quoteError = ref<string | null>(null)
/* No signal (#31, #255): the plan keeps saving on the phone; prices wait for the connection */
const offline = ref(false)
const OFFLINE_NOTE = 'You\'re offline. Your plan is saved on this phone, and I\'ll price it as soon as you\'re back online.'
let timer: ReturnType<typeof setTimeout> | undefined
/** What the quote engine and the booking route are asked for: the same request (D39, D69); flights only when booking (#540) */
function planRequest(flights = false): Record<string, unknown> {
  const body: Record<string, unknown> = { theme: slug.value, date: date.value, guests: guests.value }
  // Stops on later days of a trip say which day (#201); units put together say whose beds they are (#207)
  body.stops = stops.value.map(s => (hasStay.value && s.day) || s.guests || s.arrivals?.length ? { product: s.product, ...(hasStay.value && s.day ? { day: s.day } : {}), ...(s.guests ? { guests: s.guests } : {}), ...(s.arrivals?.length ? { arrivals: s.arrivals.map(a => a.out ? { ...a, day: homeDay(a), ...(carOf(s.product, a) ? { carDay: Math.min(Math.max(0, carOf(s.product, a)!.day), lastDay.value) } : {}) } : { ...a, day: hasStay.value ? a.day ?? 0 : 0 }) } : {}) } : s.product)
  if (hasStay.value) body.nights = nights.value
  // Booking through a company's link (#585, D256): the server prices its stops at the company's card; not for a group's shared plan
  const company = groupCode.value ? undefined : companyToken()
  if (company) body.company = company
  // What the guest would like that I can't book reaches the host with the booking (#175, D354). A shared plan keeps its own (#868)
  if (flights && wishes.value.length && !groupCode.value) body.wishes = wishes.value.map(w => w.at ? `${w.at} ${w.text}` : w.text)
  return flights ? body : withoutFlights(body)
}
/** Refused because the day just filled: ask again, so the plan they come back to says which stop and what's still free */
function bookClosed(stale: boolean) {
  bookOpen.value = false
  // The new day prices itself
  if (!dayGone() && stale) requote()
}
async function requote() {
  if (!bookable.value || !stops.value.length) {
    quote.value = null
    return
  }
  pricing.value = true
  quoteError.value = null
  try {
    quote.value = await $fetch<QuoteResponse>('/api/plan/quote', { method: 'POST', body: planRequest() })
  }
  catch (e) {
    const err = e as { data?: { statusMessage?: string, data?: { unavailable?: unknown } }, statusMessage?: string }
    // A stop the guest added that is no longer offered: take it out, say so, and price the rest (#168)
    const gone = Array.isArray(err.data?.data?.unavailable) ? (err.data!.data!.unavailable as unknown[]).filter((x): x is string => typeof x === 'string') : []
    const dropping = stops.value.filter(s => gone.includes(s.product))
    if (dropping.length) {
      shape(stops.value.filter(s => !gone.includes(s.product)), `${dropping.map(s => s.label).join(' and ')} ${dropping.length > 1 ? 'are' : 'is'} no longer offered, so I took ${dropping.length > 1 ? 'them' : 'it'} out.`)
      return
    }
    // The company's link has ended (#585, D256): forget it and price the day as anyone's
    if ((err.data?.data as { companyLink?: string } | undefined)?.companyLink === 'ended') {
      forgetCompanyLink()
      return requote()
    }
    // A price for the plan as it was is wrong for the plan as it is now (#255)
    quote.value = null
    if (!navigator.onLine) offline.value = true
    quoteError.value = offline.value ? OFFLINE_NOTE : err.data?.statusMessage || err.statusMessage || 'I could not price the day just now. Check your connection and try again.'
  }
  finally {
    pricing.value = false
  }
}
watch([date, guests, nights, ready, () => stops.value.map(s => `${s.product}:${s.guests ?? ''}:${s.arrivals?.map(a => `${a.day ?? 0}/${a.people}/${a.childSeats}/${a.bags}/${a.out || a.share ? a.at : ''}/${a.share ? 1 : ''}`).join('+') ?? ''}`).join()], () => {
  if (!ready.value) return
  clearTimeout(timer)
  timer = setTimeout(requote, 250)
})
watch([date, guests, stops, nights, wishes, spend, feel, ready, ownName], () => {
  if (!ready.value || groupCode.value) return
  store.save({ theme: storeKey.value, name: ownName.value ?? undefined, date: date.value, guests: guests.value, stops: shaped.value || stops.value.some(s => s.auto) ? stops.value : undefined, nights: hasStay.value ? nights.value : undefined, wishes: wishes.value.length ? wishes.value : undefined, spend: spend.value ?? undefined, feel: feel.value ?? undefined }).then(() => { saved.value = true })
  // The app opens on this plan until its day, wherever that moves
  if (pocket.read()?.to === pocketed.value.to) pocket.put(pocketed.value)
}, { deep: true })

/* What each stop is */
const lineFor = (product: string, arrival?: number) => quote.value?.lines.find(l => l.product === product && (arrival == null || l.arrival === arrival)) ?? null
/** A stay's nights at their own rates (#209): "1 weekday night × GH₵704 + 1 weekend night × GH₵880" */
const nightsWords = (product: string) => nightRateWords(lineFor(product)?.nightRates, formatCedis)
const bundleStop = (product: string) => t.value.bundle.find(s => s.product === product)
const optionFor = (product: string) => options.value?.find(o => o.slug === product)
const rideOf = (product: string) => optionFor(product)?.ride
const about = useApproxPrice()
const photoFor = (product: string) => optionFor(product)?.photo ?? null
/** All the stop's photos for its sheet (#228), the cover alone when that's all there is */
const photosFor = (product: string) => {
  const o = optionFor(product)
  return o?.photos?.length ? o.photos : o?.photo ? [o.photo] : []
}
const infoFor = (product: string) => {
  const b = bundleStop(product)
  const o = optionFor(product)
  return {
    kind: b?.kind ?? o?.kind ?? null,
    partnerName: b?.partnerName ?? o?.partnerName ?? null,
    durationMinutes: b?.durationMinutes ?? o?.durationMinutes ?? null
  }
}
/** Where a stop is and its town: with the page for the occasion's own, so the server draws the same drive (#1270) */
const whereOf = (product: string) => {
  const at = optionFor(product) ?? bundleStop(product) ?? suggestions.value.flatMap(o => o.picks).find(p => p.slug === product)
  return { place: at?.place ?? null, town: at?.town ?? null }
}
const layoutStops = computed<LayoutStop[]>(() => stops.value.map(s => ({
  product: s.product,
  label: s.label,
  kind: infoFor(s.product).kind,
  durationMinutes: infoFor(s.product).durationMinutes,
  startTimes: lineFor(s.product)?.startTimes,
  // Departures already sold out (#734): only on a day with another; a full day is locked instead
  ...(lineFor(s.product)?.fullTimes && lineFor(s.product)!.availability !== 'full' ? { fullTimes: lineFor(s.product)!.fullTimes, soldOutTimes: lineFor(s.product)!.soldOutTimes } : {}),
  at: s.at,
  day: s.day,
  place: whereOf(s.product).place,
  ...(s.arrivals?.length ? { arrivals: s.arrivals.map((a, i) => ({ at: a.at, day: a.out ? homeDay(a) : hasStayStops.value ? a.day ?? 0 : 0, ride: a.share ? lineFor(s.product, i)?.ride?.n : undefined })), waitMinutes: optionFor(s.product)?.pickup?.waitMinutes ?? null, ...(s.arrivals[0]!.out ? { out: true, leadMinutes: optionFor(s.product)?.dropoff?.leadMinutes ?? null } : {}) } : {})
})))
/** Where they are going, from this phone (#1270, D470) */
const { to: goingTo } = useTrip()
/** The stops with a place, in the order of the day */
const onMap = computed(() => {
  const order = day.value.flatMap(i => i.type === 'stop' ? [i.product] : [])
  return stopsToBeNear(layoutStops.value.map(s => ({ ...s, kind: kindOf(s), town: whereOf(s.product).town })).sort((a, b) => order.indexOf(a.product) - order.indexOf(b.product)))
})
/** What to sleep near: the day's stops, or with none on the map yet, the place they chose */
const doing = computed(() => onMap.value.length || !goingTo.value ? onMap.value : [{ product: '', noun: goingTo.value.name, place: { lat: goingTo.value.lat, lng: goingTo.value.lng }, town: goingTo.value.name }])
/** Where the drive from Accra goes: the stop its minutes are to */
const driveTown = computed(() => { const to = driveStop(layoutStops.value); return to ? whereOf(to.product).town : null })
/** How the day is laid out: the trip's nights and System → Planner's rules */
const layoutOpts = computed(() => ({ nights: nights.value, rules: driveByRoad(plannerRules.value.day, layoutStops.value, plannerRules.value.road), driveTo: driveTown.value, road: plannerRules.value.road, airportWait: plannerRules.value.pickup.waitMinutes, airportLead: plannerRules.value.pickup.leadMinutes }))
/* The flight home (#644, D298): its own day, and the car it needs, as the server works it out */
const lastDay = computed(() => hasStayStops.value ? nights.value : 0)
const homeDay = (a: Arrival) => Math.min(a.day ?? lastDay.value, lastDay.value + 1)
function carOf(product: string, a: Arrival) {
  if (!a.out || !isClock(a.at)) return null
  const r = plannerRules.value
  return carHome(layoutStops.value, { at: a.at, day: homeDay(a) }, optionFor(product)?.dropoff?.leadMinutes ?? r.pickup.leadMinutes, lastDay.value, r.day, r.road)
}
const day = computed(() => layoutDay(layoutStops.value, layoutOpts.value))
/** They said they are going somewhere this day isn't near: say so, with the way to what is (D470) */
const awayFromTo = computed(() => {
  const going = goingTo.value
  const spots = [...onMap.value.map(s => s.place), ...stayStops.value.map(s => whereOf(s.product).place)].filter(p => !!p)
  if (!going || !spots.length) return null
  const m = Math.min(...spots.map(p => travelMinutes(going, p, plannerRules.value.road)))
  return shownMinutes(m) > reachSteps(plannerRules.value.road.reachMinutes)[0]! ? { town: going.name, words: `This day is ${travelWords(m)} from ${going.name}.` } : null
})
/** The towns the trip goes through, in order (P1): where the car starts, then each once */
const towns = computed(() => {
  const start = day.value.some(i => i.type === 'stop' && i.arrival != null && !i.out) ? 'Kotoka airport' : stops.value.some(s => fromAccraStop(s)) ? 'Accra' : null
  const on = day.value.flatMap(i => i.type === 'stop' && i.kind !== 'transfer' && i.kind !== 'add_on' ? [whereOf(i.product).town] : [])
  return [...new Set([start, ...on].filter((t): t is string => !!t))]
})
/** Free time that starts with a drive to the next town: "About 20 min to Senchi, then 3 hours free" */
function gapLine(n: number): string {
  const item = day.value[n] as GapItem
  const nextStop = day.value.slice(n + 1).find((i): i is StopItem => i.type === 'stop')
  const leg = item.after && nextStop && nextStop.day === item.day && nextStop.kind !== 'transfer' ? legWords(whereOf(item.after), whereOf(nextStop.product), plannerRules.value.road) : null
  return leg && item.minutes > leg.minutes ? `${leg.words}, then ${lc(freeTime(item.minutes - leg.minutes))} free` : `${freeTime(item.minutes)} free`
}
/** A stay makes it a trip, with nights and a day you leave (#173, #174) */
const hasStay = computed(() => layoutStops.value.some(s => kindOf(s) === 'stay_night'))
/** The same, read from the stops themselves, for the layout's own input */
const hasStayStops = computed(() => stops.value.some(s => (infoFor(s.product).kind ?? guessKind(s.product, s.label)) === 'stay_night'))
type StopItem = Extract<LayoutItem, { type: 'stop' }>
type GapItem = Extract<LayoutItem, { type: 'gap' }>
const fixed = (k: StopKind | null) => k === 'transfer' || k === 'stay_night'
const kindOf = (s: { product: string, label: string, kind: StopKind | null }) => s.kind ?? guessKind(s.product, s.label)
/** Keep the guest's choices (at) when the layout reorders */
const withTimes = (next: LayoutStop[]): PlanStop[] => next.map((s) => {
  const was = stops.value.find(x => x.product === s.product)
  return { product: s.product, label: s.label, ...(s.at ? { at: s.at } : {}), ...(s.day ? { day: s.day } : {}), ...(was?.guests ? { guests: was.guests } : {}), ...(was?.auto ? { auto: true } : {}), ...(was?.arrivals ? { arrivals: was.arrivals } : {}), ...(was?.chosen ? { chosen: true as const } : {}) }
})

const priced = computed(() => quote.value?.lines.filter(l => l.amountPesewas != null).length ?? 0)
const toConfirm = computed(() => (quote.value?.lines.length ?? 0) - priced.value)
const progress = computed(() => quote.value?.lines.length ? Math.round(priced.value / quote.value.lines.length * 100) : 0)
const hours = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} ${m === 60 ? 'hour' : 'hours'}` : `${Math.floor(m / 60)} h ${m % 60} min`
const freeTime = (m: number) => m >= 90 ? `${Math.round(m / 30) / 2} hours` : m >= 60 ? 'An hour' : `${m} minutes`
const AVAILABILITY: Record<StopAvailability, { label: string, tone: string }> = {
  open: { label: 'Open that day', tone: 'ok' },
  on_request: { label: 'Partner confirms', tone: 'req' },
  closed: { label: 'Closed that day', tone: 'no' },
  full: { label: 'Full that day', tone: 'no' },
  too_short: { label: 'More nights needed', tone: 'no' }
}
const availabilityWords = (product: string) => lineFor(product)!.soldOut ? 'Sold out that day' : AVAILABILITY[lineFor(product)!.availability].label
/** "Sold out at 10:00", under a stop that still has another departure (#734) */
const goneTimes = (product: string) => {
  const l = lineFor(product)
  if (!l || l.availability === 'full') return null
  const some = l.fullTimes?.filter(t => !l.soldOutTimes?.includes(t)) ?? []
  return [l.soldOutTimes?.length ? `Sold out at ${l.soldOutTimes.join(' and ')}` : null, some.length ? `Too few places left for ${guests.value} at ${some.join(' and ')}` : null].filter(Boolean).join('. ') || null
}
/* Through a company's booking link, the lists show its agreed prices, as the total does (#641, D285); not for a group's shared plan. An agreed price is one figure, so no "from" (#209) */
const agreed = useCompanyPrices(date, computed(() => ready.value && !groupCode.value))
const optionPrice = (o: Option) => {
  const price = agreed.priceOf(o.slug, o.guestPricePesewas)
  const words = unitPriceWords(agreed.isAgreed(o.slug) ? { guestPricePesewas: price, priceBasis: o.priceBasis } : o)
  return words ? words + (agreed.isAgreed(o.slug) ? ' (your company\'s price)' : '') : 'Price to confirm'
}

/* The sheet: one stop, or a free gap */
const sheet = ref<HTMLDialogElement | null>(null)
const picked = ref<{ type: 'stop', item: StopItem } | { type: 'gap', item: GapItem } | { type: 'kind', item: string } | null>(null)
function openStop(item: StopItem, focus?: 'time') {
  dismissHint()
  picked.value = { type: 'stop', item }
  sheet.value?.showModal()
  // Opened from the time beside the stop: put the guest on its time now (#187)
  if (focus === 'time') {
    nextTick(() => {
      const el = sheet.value?.querySelector<HTMLButtonElement>('.time-chip[aria-pressed="true"]')
      el?.focus()
      el?.scrollIntoView({ inline: 'center', block: 'nearest' })
    })
  }
}
function openGap(item: GapItem) {
  picked.value = { type: 'gap', item }
  sheet.value?.showModal()
}
function closeSheet() {
  sheet.value?.close()
}

/* Build your own (#111): add by kind, tell me, or start from one of my plans in the mood */
const addKinds = ADD_KINDS
function openKind(key: string) {
  picked.value = { type: 'kind', item: key }
  sheet.value?.showModal()
}
/** Its row on the plan stays the same one when the vehicle changes, so a keyboard keeps its place */
const rowKey = (product: string) => { const ride = rideOf(product); return ride && stops.value.filter(s => rideOf(s.product) === ride).length < 2 ? ride : product }
/** The stop on the plan that is this ride, in whichever vehicle */
const onRide = (ride?: string) => ride ? stops.value.find(s => rideOf(s.product) === ride) : undefined
const byPrice = (a: Option, b: Option) => (a.guestPricePesewas ?? Infinity) - (b.guestPricePesewas ?? Infinity)
/** What isn't in the plan. A ride's vehicles are one thing to add, shown at the lowest price: the vehicle is picked on the plan (#1083) */
const toAdd = computed(() => {
  const all = (options.value ?? []).filter(o => !inPlan.value.has(o.slug))
  return all.filter(o => !o.ride || (!onRide(o.ride) && o === all.filter(x => x.ride === o.ride).sort(byPrice)[0]))
})
const pickedKind = computed(() => picked.value?.type === 'kind' ? ADD_KINDS.find(g => g.key === picked.value!.item) ?? null : null)
const ofKind = computed(() => {
  const g = pickedKind.value
  if (!g) return []
  return toAdd.value.filter(o => !!o.kind && g.kinds.includes(o.kind)).slice(0, 8)
})
/** A new stop joins the end of the day unpinned; the layout puts transfers first, stays and dinner last */
function addOption(o: Option) {
  shape([...stops.value, { product: o.slug, label: o.name }], `Added ${lc(o.name)} to your day.`)
  closeSheet()
}
const talkInput = ref<HTMLInputElement | null>(null)
const focusTalk = () => talkInput.value?.focus()
const { data: moodThemes } = useFetch<Array<{ slug: string, name: string, status: string }>>('/api/themes', { server: false, lazy: true, default: () => [], key: 'themes-list-own', immediate: !!own })
const readyPlans = computed(() => own ? moodThemes.value.filter(x => x.status === 'bookable' && (own === 'day' || moodOf(x.slug) === own)).slice(0, 4) : [])
const pickedStop = computed(() => picked.value?.type === 'stop' ? day.value.find((i): i is StopItem => i.type === 'stop' && i.product === (picked.value!.item as StopItem).product) ?? null : null)
const pickedGap = computed(() => picked.value?.type === 'gap' ? picked.value.item : null)
const inPlan = computed(() => new Set(stops.value.map(s => s.product)))
const family = (k: StopKind | null) => k === 'day_pass' ? 'experience' : k
const swaps = computed(() => {
  const s = pickedStop.value
  if (!s) return []
  const k = family(kindOf(s))
  return toAdd.value.filter(o => family(o.kind) === k && !fixed(o.kind)).slice(0, 6)
})
/**
 * What fits a gap: its length, and its hour (no dinner at 16:00, #160). Each
 * option is tried where it would naturally go after the stop before the gap,
 * 15 minutes on as between any two stops, a lunch from 12:00 (#201). It isn't
 * pinned, so once the quote brings its schedule it moves to its own start
 * time. It's offered only if it lands inside the gap without a clash.
 */
const tryStop = (g: GapItem, o: Option, at?: string) => {
  const stop: LayoutStop = { product: o.slug, label: o.name, kind: o.kind, durationMinutes: o.durationMinutes, day: g.day, ...(at ? { at } : {}) }
  const next = insertStop(layoutStops.value, stop, g.after)
  const added = layoutDay(next, layoutOpts.value).find((i): i is StopItem => i.type === 'stop' && i.product === o.slug) ?? null
  return { next, added }
}
const trialIn = (g: GapItem, o: Option) => tryStop(g, o)
const fitsGap = (g: GapItem, added: StopItem | null) => {
  if (!added || added.clash || added.day !== g.day) return false
  // An extra goes with the stop before it; a free day has none
  if (added.kind === 'add_on') return !!g.after
  const from = toMinutes(g.start)
  return toMinutes(added.start) >= from && toMinutes(added.end ?? added.start) <= from + g.minutes
}
const fillers = computed(() => {
  const g = pickedGap.value
  if (!g) return []
  return (options.value ?? []).filter((o) => {
    if (inPlan.value.has(o.slug) || fixed(o.kind) || (o.durationMinutes != null && o.durationMinutes > g.minutes)) return false
    return fitsGap(g, trialIn(g, o).added)
  }).slice(0, 6)
})
const tip = computed(() => {
  const s = pickedStop.value
  if (!s) return null
  if (unavailable(s.product)) return `${unavailableWhy(s.product)}, so I can't book it then. ${hasStay.value ? 'Put it on another day' : 'Change the day'}, swap it, or remove it.`
  if (s.clash) return s.clash
  if (fixed(kindOf(s))) return kindOf(s) === 'transfer' ? 'Your driver collects you in Accra and brings you home. Times move with your day.' : `Check-in is from ${toClock(plannerRules.value.day.checkIn)}.`
  if (s.pinned && s.suggested !== s.start) return `You chose ${s.start}. I'd suggest ${s.suggested} here.`
  return `I've put this at ${s.start}${s.end && s.end !== s.start ? `, ending about ${s.end}` : ''}.`
})

/* Changing a time without dragging (#187): a row of start times in the stop's sheet,
   the partner's own when it has a schedule, each marked if it doesn't fit */
const timeOptions = computed(() => pickedStop.value && movable(pickedStop.value) ? startOptions(layoutStops.value, pickedStop.value.product, layoutOpts.value) : [])
const scheduledTimes = computed(() => !!pickedStop.value && (lineFor(pickedStop.value.product)?.startTimes?.length ?? 0) > 0)
function setTime(product: string, at: string) {
  if (lockedReply(product)) return
  const o = timeOptions.value.find(x => x.at === at)
  if (o?.current) return
  // My suggested time unpins the stop, so it keeps flowing with the day
  const next = o?.suggested ? stops.value.map(s => s.product === product ? { product: s.product, label: s.label } : s) : withTimes(moveStop(layoutStops.value, product, at, layoutOpts.value))
  const heads = o?.clash ?? o?.late
  shape(next, `Moved ${lc(labelOf(product))} to ${at}.${heads ? ` Heads up: ${heads}` : ''}`)
}
const timeLabel = (o: StartOption) => o.full ? `${o.at}, ${o.full}${o.current ? ', your time now' : ''}` : `${o.at}${o.current ? ', now' : ''}${o.suggested ? ', my suggestion' : ''}${o.clash ? `, doesn't fit: ${o.clash}` : o.late ? `, ${o.late}` : ''}`
function remove(product: string) {
  const label = labelOf(product)
  shape(stops.value.filter(s => s.product !== product), `Took ${lc(label)} out of your day.`)
  closeSheet()
}
/** The same stop in another vehicle: its people, flights and day stay (#1083, D419) */
const inVehicle = (product: string, v: { product: string, name: string }, chosen?: true): PlanStop[] => stops.value.filter(s => s.product === product || s.product !== v.product).map(s => s.product === product ? { ...s, product: v.product, label: v.name, chosen } : s)
/** Each ride's vehicles, by the stop as it is now: until the new prices are in, the last ones. A flight home one can't make is known only here, since flights aren't sent for a price; children's seats are known here first */
const vehicles = computed(() => Object.fromEntries(stops.value.map(s => [s.product, Object.values(quote.value?.vehicles ?? {}).find(l => l.some(v => v.product === s.product))?.map((v) => {
  const why = shortOfSeats(s, optionFor(v.product)) ? 'Not enough children\'s seats' : v.why ?? (s.arrivals?.some(a => homeProblem(v.product, a)) ? 'Can\'t make that flight' : null)
  return { ...v, why }
})])))
function pickVehicle(product: string, to: string) {
  const v = vehicles.value[product]!.find(x => x.product === to)!
  shape(inVehicle(product, v, true), `Changed to ${lc(v.name)}.`)
}
/** The lowest price that takes everyone, until they pick a vehicle, or when theirs can't be had; never under the booking sheet */
function lowestVehicle() {
  if (bookOpen.value) return
  for (const s of stops.value) {
    const list = vehicles.value[s.product]
    const why = list?.find(v => v.product === s.product)?.why
    if (!list || (s.chosen && !why)) continue
    // One whose car leaves on another day was priced for the wrong day
    const day = (p: string) => s.arrivals?.map(a => Math.max(0, carOf(p, a)?.day ?? 0)).join()
    const low = list.filter(v => !v.why && day(v.product) === day(s.product)).sort((a, b) => a.amountPesewas! - b.amountPesewas!)[0]
    if (!low || low.product === s.product) continue
    stops.value = inVehicle(s.product, low)
    if (s.chosen) reply.value = `Changed to ${lc(low.name)}. ${s.label}: ${lc(why!)}.`
  }
}
function swap(product: string, o: Option) {
  const was = labelOf(product)
  shape(stops.value.map(s => s.product === product ? { product: o.slug, label: o.name } : s), `Swapped ${lc(was)} for ${lc(o.name)}.`)
  closeSheet()
}
function fill(g: GapItem, o: Option) {
  // An extra (a cake, a set-up) goes with the stop before the gap; anything else where it fits in the gap, flowing with the day
  const extra = o.kind === 'add_on'
  const trial = trialIn(g, o)
  // No time in the reply: a stop with a schedule moves to its own start once priced; the card shows it
  shape(withTimes(trial.next),
    extra && g.after ? `Added ${lc(o.name)} to your ${lc(labelOf(g.after))}.` : g.after ? `Added ${lc(o.name)} after ${lc(labelOf(g.after))}.` : `Added ${lc(o.name)} to ${dateAfter(g.day)}.`)
  closeSheet()
}
const labelOf = (product: string) => stops.value.find(s => s.product === product)?.label ?? 'that stop'
/** Put a stop on another day of the trip (#201) */
function setDay(product: string, d: number) {
  const now = stops.value.find(s => s.product === product)
  if (!now || (now.day ?? 0) === d) return
  shape(withTimes(moveToDay(layoutStops.value, product, d)), `Moved ${lc(labelOf(product))} to ${dateAfter(d)}${d === nights.value ? ', the day you leave' : ''}.`)
  closeSheet()
}

/* A stop closed or full on the chosen date is locked (#176): no new time fixes it,
   so the guest changes the day, swaps it or removes it; it will also block booking */
const unavailable = (product: string) => ['closed', 'full', 'too_short'].includes(lineFor(product)?.availability ?? '')
/** A stay booked for fewer nights than it takes from that arrival day (#215): the nights the trip needs */
const needsNights = (product: string) => lineFor(product)?.availability === 'too_short' && lineFor(product)?.minNights ? lineFor(product)!.minNights! + (lineFor(product)!.day ?? 0) : null
/** No car left for this flight (#734); its card says so, as any other stop's does */
const noCar = (item: StopItem) => {
  const l = lineFor(item.product, item.arrival)
  return l && ['closed', 'full'].includes(l.availability) ? `${l.availability === 'closed' ? 'It doesn\'t run' : l.soldOut ? 'It\'s sold out' : 'Too few are left'} on ${longDateOf(l.day ?? 0)}. I can't book it that day.` : null
}
const unavailableWhy = (product: string) => lineFor(product)?.availability === 'too_short' ? (lineFor(product)?.note ?? 'It needs more nights') : `${lineFor(product)?.soldOut ? 'Sold out' : lineFor(product)?.availability === 'full' ? 'Full' : 'Closed'} on ${longDateOf(lineFor(product)?.day ?? 0)}`
/** A stop whose time the guest can change: not transport, a night, an extra, or locked */
const movable = (item: StopItem) => !fixed(kindOf(item)) && item.kind !== 'add_on' && !unavailable(item.product)
function lockedReply(product: string): boolean {
  if (!unavailable(product)) return false
  reply.value = `${labelOf(product)} is ${lc(unavailableWhy(product))}, so a new time won't help. ${hasStay.value ? 'Put it on another day' : 'Change the day'}, swap it or remove it.`
  return true
}

/* The When picker: open the calendar from anywhere on the field, laptops included (#171) */
const dateInput = ref<HTMLInputElement | null>(null)
function openPicker(e?: Event) {
  openDatePicker(dateInput.value, e)
}

/* Wishes: what the guest wants in free time that I can't book yet, kept for their host (#175) */
const wish = ref('')
function addWish(g: GapItem) {
  const text = wish.value.trim().slice(0, 200)
  if (!text) return
  wishes.value = [...wishes.value.filter(w => w.at !== g.start), { at: g.start, text }].sort((a, b) => a.at.localeCompare(b.at)).slice(0, 10)
  reply.value = `Noted for ${g.start}: "${text}". I'll pass it to your host when you book${groupCode.value ? '. Save for the group, so they see it too' : ''}.`
  wish.value = ''
  closeSheet()
}
const dropWish = (wish: { at: string, text: string }) => { wishes.value = wishes.value.filter(w => w !== wish) }

/** "Island cruise on the Volta" → "island cruise on the Volta", for the middle of a sentence */
const lc = midSentence

/* Hold the grip and drag a stop to a new time */
const PX_PER_HALF_HOUR = 22
const drag = ref<{ product: string, startY: number, dy: number, from: number, x: number, y: number } | null>(null)
const dragTo = computed(() => {
  if (!drag.value) return null
  const m = drag.value.from + Math.round(drag.value.dy / PX_PER_HALF_HOUR) * 30
  return toClock(Math.min(Math.max(m, 6 * 60), 21 * 60 + 30))
})
function grab(e: PointerEvent, item: StopItem) {
  dismissHint()
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  drag.value = { product: item.product, startY: e.clientY, dy: 0, from: toMinutes(item.start), x: e.clientX, y: e.clientY }
}
function dragMove(e: PointerEvent) {
  if (!drag.value) return
  drag.value.dy = e.clientY - drag.value.startY
  drag.value.x = e.clientX
  drag.value.y = e.clientY
}
/** While dragging (#187): what the drop would do, shown in the bubble by the finger */
const dragPreview = computed(() => drag.value && dragTo.value && dragTo.value !== toClock(drag.value.from)
  ? previewStart(layoutStops.value, drag.value.product, dragTo.value, layoutOpts.value)
  : null)
const bubbleStyle = computed(() => {
  if (!drag.value || !import.meta.client) return {}
  const left = Math.min(Math.max(drag.value.x - 200, 12), window.innerWidth - 232)
  return { left: `${left}px`, top: `${Math.max(drag.value.y - 96, 12)}px` }
})

/* First visit (#187): one quiet hint on the first stop that can move, until "Got it" or the first move */
const HINT_KEY = 'senchi:planner-hint-seen'
const hintOpen = ref(false)
function dismissHint() {
  if (!hintOpen.value) return
  hintOpen.value = false
  try {
    localStorage.setItem(HINT_KEY, '1')
  }
  catch {
    // Private browsing or storage off: the hint simply shows again next time
  }
}
/*
 * Stays that fit (#207, D46): ranked for the occasion, the group, the nights,
 * the spend and the feel, with Senchi's units put together for a group when
 * no one place sleeps everyone. While the stay is mine (auto) it follows the
 * guest's changes; once they pick one, it stays theirs unless it no longer
 * sleeps the group.
 */
const suggestions = ref<StayOptionOut[]>([])
/** Stays left out only for needing more nights than the trip has (#215) */
const tooShort = ref<Array<{ slug: string, minNights: number }>>([])
/** Stays that would fit but are sold those nights (#274) */
const taken = ref<string[]>([])
/** Stays left out because children are coming (#866) */
const forAdults = ref<string[]>([])
const suggested = ref(false)
let suggestTimer: ReturnType<typeof setTimeout> | undefined
let asked = 0
async function suggest() {
  if (!bookable.value) return
  const n = ++asked
  try {
    const ask = { date: date.value, nights: hasStay.value ? nights.value : 1, guests: guests.value, ...(children.value ? { children: children.value } : {}), occasion: slug.value, ...(spend.value ? { spend: spend.value } : {}), ...(feel.value ? { feel: feel.value } : {}), ...(stayStops.value.length && !stayStops.value.every(s => s.auto) ? { keep: keyOf(stayStops.value) } : {}) }
    type Stays = { options: StayOptionOut[], tooShort?: Array<{ slug: string, minNights: number }>, taken?: string[], adultsOnly?: string[] }
    const usual = () => $fetch<Stays>('/api/stays/suggest', { query: ask })
    // Through a company's link (#641, D285): its stays at its prices; the token goes in the body, never the address. Only a link that has ended means the usual prices; any other failure shows no stays, and the signal coming back asks again
    const company = groupCode.value ? undefined : companyToken()
    const res = company ? await $fetch<Stays>('/api/stays/suggest', { method: 'POST', body: { ...ask, company } }).catch((e: { data?: { data?: { companyLink?: string } } }) => {
      if (e.data?.data?.companyLink !== 'ended') throw e
      return usual()
    }) : await usual()
    if (n === asked) {
      suggestions.value = res.options
      tooShort.value = res.tooShort ?? []
      taken.value = res.taken ?? []
      forAdults.value = res.adultsOnly ?? []
    }
  }
  catch {
    if (n === asked) suggestions.value = []
  }
  finally {
    if (n === asked) suggested.value = true
  }
}
watch([date, guests, children, nights, spend, feel, ready, hasStay], () => {
  if (!ready.value) return
  clearTimeout(suggestTimer)
  suggestTimer = setTimeout(suggest, 200)
})
const isStay = (s: PlanStop) => kindOf({ product: s.product, label: s.label, kind: infoFor(s.product).kind }) === 'stay_night'
const stayStops = computed(() => stops.value.filter(isStay))
const keyOf = (list: Array<{ product?: string, slug?: string }>) => sameRooms(list.map(x => x.product ?? x.slug).join('+'))
/** The option the current stay is, if it's one of the suggestions */
const currentStay = computed(() => suggestions.value.find(o => sameRooms(o.key) === keyOf(stayStops.value)) ?? null)
const names = (o: StayOptionOut) => {
  const n = o.picks.map(p => p.name)
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? ''
}
/** The reasons as one phrase; names keep their capitals */
const why = (o: StayOptionOut) => o.why.map(w => w.charAt(0).toLowerCase() + w.slice(1)).join(', ')
/** A tight pick names the roomier one (#214): "F2, a flat for two is GH₵293 more and roomier." */
const roomierLine = (o: StayOptionOut | null) => o?.roomier ? `${o.roomier.names.join(' and ')} ${o.roomier.names.length > 1 ? 'are' : 'is'} ${formatCedis(o.roomier.morePesewas)} more and roomier.` : null
const roomierOption = (o: StayOptionOut | null) => o?.roomier ? suggestions.value.find(x => x.key === o.roomier!.key) ?? null : null
/** A stay option in the plan where the stay was (or at the end), each unit with its share */
function placeStay(o: StayOptionOut, auto: boolean): PlanStop[] {
  const picks: PlanStop[] = o.picks.map(p => ({ product: p.slug, label: p.name, ...(o.picks.length > 1 ? { guests: p.guests } : {}), ...(auto ? { auto: true } : {}) }))
  const at = stops.value.findIndex(isStay)
  const rest = stops.value.filter(s => !isStay(s))
  return at < 0 ? [...rest, ...picks] : [...rest.slice(0, at), ...picks, ...rest.slice(at)]
}
const withShare = (s: PlanStop, g: number | undefined): PlanStop => {
  const { guests: _was, ...rest } = s
  return g ? { ...rest, guests: g } : rest
}
const shareOf = (o: StayOptionOut, slugOf: string) => o.picks.length > 1 ? o.picks.find(p => p.slug === slugOf)?.guests : undefined
// Keep my pick in step with the trip; a guest's own pick changes only when it no longer sleeps everyone
watch([suggestions, () => stayStops.value.map(s => `${s.product}:${s.auto ? 1 : 0}:${s.guests ?? ''}`).join()], () => {
  const top = suggestions.value[0]
  const adults = stayStops.value.find(s => forAdults.value.includes(s.product))
  // Nowhere else to put them: it stays, and I say so (#866)
  if (ready.value && suggested.value && !top && adults) reply.value = `${labelOf(adults.product)} is for adults only, and I can't find another stay for all of you then. Try other dates, or Ask a person at the top.`
  if (!ready.value || !suggested.value || !top || !stayStops.value.length) return
  const mine = stayStops.value.every(s => s.auto)
  if (!mine) {
    // Still one of the places that sleep everyone: it stays theirs, with the beds shared out again
    const still = currentStay.value
    if (still) {
      if (stayStops.value.some(s => s.guests !== shareOf(still, s.product))) stops.value = stops.value.map(s => isStay(s) ? withShare(s, shareOf(still, s.product)) : s)
      return
    }
    // Too short for these nights: it stays theirs, locked, with Make it N nights on its card (#215)
    const short = stayStops.value.map(s => tooShort.value.find(x => x.slug === s.product)).find(Boolean)
    if (short) {
      reply.value = `${labelOf(short.slug)} takes at least ${short.minNights} nights from that day. Make it ${short.minNights} nights, or tap it for other places.`
      return
    }
    const gone = stayStops.value.find(s => taken.value.includes(s.product))
    const sorry = adults ? `${labelOf(adults.product)} is for adults only` : gone ? `${labelOf(gone.product)} is taken ${nights.value > 1 ? 'on those nights' : 'that night'}` : `That stay can't sleep all ${guests.value} of you then`
    stops.value = placeStay(top, true)
    reply.value = `${sorry}, so I picked ${names(top)}: ${why(top)}.`
    return
  }
  if (keyOf(stayStops.value) === sameRooms(top.key) && stayStops.value.every(s => s.guests === shareOf(top, s.product))) return
  stops.value = placeStay(top, true)
  reply.value = `For ${guests.value === 1 ? 'one' : guests.value}, I picked ${names(top)}: ${why(top)}. Tap it to see other places.`
}, { flush: 'post' })
/** The guest picks a stay: it's theirs now */
function chooseStay(o: StayOptionOut) {
  shape(placeStay(o, false), `${names(o)} it is${o.picks.length > 1 ? `: ${o.picks.map(p => `${p.guests} in ${p.name}`).join(', ')}` : ''}.`)
  closeSheet()
}
/** How near the stay on the plan is to the day's stops (#1270, D470) */
const stayNear = computed(() => stayStops.value[0] ? nearWords(whereOf(stayStops.value[0].product).place, doing.value, plannerRules.value.road) : null)
/** Why I picked the stay, on its card while it's still my pick */
const stayWhy = (product: string) => currentStay.value && stayStops.value[0]?.product === product && stayStops.value.every(s => s.auto) ? [why(currentStay.value), stayNear.value].filter(Boolean).join(', ') : null
const pickStay = (key: string) => { const o = suggestions.value.find(x => x.key === key); if (o) chooseStay(o) }
/** "Somewhere closer to the cruise": the nearest place that sleeps everyone; false when that isn't what was said */
function sleepNearer(text: string): boolean {
  const spot = stayStops.value.length ? nearerTo(text, doing.value, suggestions.value.map(o => o.picks[0]!)) : null
  const far = (o: StayOptionOut) => o.picks[0]!.place ? travelMinutes(o.picks[0]!.place!, spot!.place, plannerRules.value.road) : Infinity
  const best = spot && [...suggestions.value].sort((a, b) => far(a) - far(b))[0]
  if (!spot || !best || far(best) === Infinity) {
    // Said about the bed, so never read as something to add; what I can't place, I say
    if (!stayStops.value.length || !/\b(closer|closest|nearer|nearest)\b/i.test(text)) return false
    const about = layoutStops.value.find(s => kindOf(s) !== 'stay_night' && text.toLowerCase().includes(stopNoun(s.label).replace(/^the /, '')))
    reply.value = about ? `I don't know where ${stopNoun(about.label)} is yet, so I can't say which bed is closest.` : `Closer to what? Name a stop${doing.value[0] ? `, like "closer to ${doing.value[0].noun}"` : ' or a town'}.`
    return true
  }
  const away = shownMinutes(far(best)) ? `${travelWords(far(best))} from ${spot.words}` : `right by ${spot.words}`
  // As near as the one they have: nothing to change
  if (currentStay.value && shownMinutes(far(currentStay.value)) <= shownMinutes(far(best))) reply.value = `${names(currentStay.value)} is already the closest I have: ${away}.`
  else shape(placeStay(best, false), `${names(best)} is closer: ${away}.`)
  return true
}

/*
 * Or stay the night? (#196, #207): on a day trip, the stay that fits best.
 * When the day gets the group home after 21:00 it says why; otherwise it's
 * a quieter "make it a night". Staying adds it with one night; the drive
 * home moves to the next morning.
 */
const lateHome = computed(() => {
  const end = day.value.find(i => i.type === 'end')
  return !!(end && end.type === 'end' && end.note)
})
// Nothing to stay over after on an empty day (#111)
const nightOffer = computed(() => !stops.value.length || hasStay.value || nightDeclined.value ? null : (suggested.value ? suggestions.value[0] : linkNight.value) ?? null)
const nightDeclined = ref(false)
function stayTheNight() {
  const o = nightOffer.value
  if (!o) return
  shape(placeStay(o, true), `Added ${names(o)}. You drive home after breakfast instead.`)
  setNights(1)
}

const firstMovable = computed(() => day.value.find((i): i is StopItem => i.type === 'stop' && movable(i))?.product ?? null)
function drop() {
  const d = drag.value
  const to = dragTo.value
  drag.value = null
  if (!d || !to || to === toClock(d.from) || lockedReply(d.product)) return
  shape(withTimes(moveStop(layoutStops.value, d.product, to, layoutOpts.value)), `Moved ${lc(labelOf(d.product))} to ${to}.`)
}

/* Talk or type a change */
const said = ref('')
const reply = ref<string | null>(null)
if (linked.value.read && !route.query.g) openLink(linked.value.list)
/* The night I'd offer after a link's day comes with the page as well: it would push down what's under a short day (#808). Asked on the server only; `suggest` asks again on the phone */
const { data: linkNight } = useAsyncData<StayOptionOut | null>(`${linkedKey}-night:${link?.date}:${link?.guests}`, () => $fetch<{ options: StayOptionOut[] }>('/api/stays/suggest', { query: { date: date.value, nights: 1, guests: guests.value, ...(fromDoor.length ? { children: childrenIn(fromDoor) } : {}), occasion: slug.value } }).then(r => r.options[0] ?? null).catch(() => null), { default: () => null, immediate: import.meta.server && linkOpen && bookable.value && !hasStay.value })
function applyChange(text: string) {
  const parts: string[] = []
  const stopChange = parseStopChange(text, stops.value)
  // About the bed alone: a stop, a day or a number said with it is what they came to change
  const plain = parsePlanChange(text, todayIso())
  if (!stopChange && Object.values(plain).every(v => v == null) && asksForBed(text) && sleepNearer(text)) {
    said.value = ''
    return
  }
  if (stopChange && 'remove' in stopChange) {
    remove(stopChange.remove)
  }
  else if (stopChange && 'move' in stopChange && !lockedReply(stopChange.move)) {
    const label = labelOf(stopChange.move)
    shape(withTimes(moveStop(layoutStops.value, stopChange.move, stopChange.at, layoutOpts.value)), `Moved ${lc(label)} to ${stopChange.at}.`)
  }
  // Build your own (#111): "a boat cruise, then lunch" adds them
  const picks = stopChange ? [] : heard(text)
  if (picks.length) {
    const names = picks.map(o => lc(o.name))
    shape(picks.reduce((list, o) => withStop(list, o, text), stops.value), `Added ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}.`)
  }
  const change = parsePlanChange(text, todayIso())
  // "Quiet, on a budget" changes where you sleep (#207)
  const sleepWish = parseStayWish(text)
  if (sleepWish.spend) {
    spend.value = sleepWish.spend
    parts.push(`a ${SPENDS.find(x => x.key === sleepWish.spend)!.label.toLowerCase().replace(/^a /, '')} spend`)
  }
  if (sleepWish.feel) {
    feel.value = sleepWish.feel
    parts.push(`somewhere ${sleepWish.feel}`)
  }
  const who = setWho(change)
  if (who) parts.push(who)
  if (change.date) {
    if (change.date < todayIso()) parts.push('not a past date')
    else if (change.date < earliestIso()) parts.push(`not that day, the first I can book is ${formatDate(new Date(`${earliestIso()}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}`)
    else {
      date.value = change.date
      parts.push(longDate.value)
    }
  }
  if (parts.length) reply.value = `${stopChange || picks.length ? `${reply.value} ` : ''}Done: ${parts.join(', ')}. I've priced the day again.`
  // Words the planner can't do itself go to the concierge when it's on (D248); otherwise, or if it can't answer, the reply as always
  else if (!stopChange && !picks.length) {
    if (offline.value) reply.value = cantDoReply()
    else void askConcierge(text, (r) => { reply.value = r })
  }
  said.value = ''
}
const cantDoReply = () => own && !stops.value.length ? 'Tell me what you\'d like in the day, like "a boat cruise, then lunch", or add by kind.' : 'I can change the date, the group, a stop or where you sleep. Try "6 of us on Sunday", "move lunch to 3pm", "skip the cruise" or "quiet, on a budget".'

/*
 * The AI concierge (#61, D248, chosen 19 Dec, canvas "AI concierge on the web", A):
 * only words the planner didn't understand are sent, with the plan on screen
 * (stops as slugs, date, group, nights). Its change lands on the plan with Undo
 * and the NEW mark, and is priced again by the quote engine like any change;
 * its words are shown as mine. Off, failing or past its limit, the planner
 * replies as it always has (D40).
 */
const concierge = useConcierge(() => slug.value)
const conciergeAsked = ref<string | null>(null)
const conciergeExtra = ref<{ link?: { url: string, label: string }, person?: boolean } | null>(null)
const conciergeNew = ref<string[]>([])
/** The reply that came from the concierge: "You asked" and its buttons show only while it's the one on screen */
const conciergeReply = ref<string | null>(null)
const personHref = computed(() => whatsappLink(config.supportWhatsapp as string | undefined, import.meta.client ? `${window.location.origin}${route.path}` : undefined))
/** The first-use line, in the sky and in the chat start alike; once it has been on screen a message may go (D239) */
const noticeOnScreen = computed(() => concierge.available.value && !concierge.noticeSeen.value)
watch(noticeOnScreen, (on) => { if (on) nextTick(() => concierge.shown()) })
const conciergeNotice = computed(() => concierge.status.value ? `I'm an AI helper. What you type here that I can't do myself goes to ${concierge.status.value.provider.name} (in ${concierge.status.value.provider.country}) so I can answer. We keep it for ${concierge.status.value.keepDays} ${concierge.status.value.keepDays === 1 ? 'day' : 'days'}. Please don't type names or phone numbers.` : '')
async function askConcierge(text: string, say: (reply: string) => void) {
  // Whether it's on is asked when the talk box gets focus; a quick sender may get here first
  await concierge.wake()
  if (!concierge.available.value) return say(cantDoReply())
  conciergeAsked.value = text.trim().slice(0, 200)
  conciergeExtra.value = null
  const a = await concierge.ask(text, { date: date.value, guests: guests.value, ...(hasStay.value ? { nights: nights.value } : {}), stops: stops.value.map(s => ({ product: s.product, ...(s.day ? { day: s.day } : {}) })) })
  if (a?.held) {
    // Sent before the line about the AI helper was on screen (the mic, or a quick send): nothing went out; ask again
    conciergeAsked.value = null
    said.value = text
    return say('Before I answer, read the line above about the AI helper. Then send that again.')
  }
  if (!a?.reply) {
    conciergeAsked.value = null
    return say(cantDoReply())
  }
  if (a.plan) {
    const before = new Set(stops.value.map(s => s.product))
    const keep = new Map(stops.value.map(s => [s.product, s]))
    const next = a.plan.stops.filter(s => a.plan!.labels[s.product]).map(s => ({ ...(keep.get(s.product) ?? { ...onRide(rideOf(s.product)), chosen: true as const }), product: s.product, label: a.plan!.labels[s.product]!, ...(s.day ? { day: s.day } : { day: undefined }) }))
    if (a.plan.date !== date.value && a.plan.date >= earliestIso() && a.plan.date <= latestIso()) date.value = a.plan.date
    if (a.plan.guests !== guests.value) setGuests(a.plan.guests)
    if (a.plan.nights && a.plan.nights !== nights.value) setNights(a.plan.nights)
    if (next.length) shape(next, a.reply)
    conciergeNew.value = next.filter(s => !before.has(s.product)).map(s => s.product)
  }
  conciergeExtra.value = a.link || a.person ? { link: a.link, person: a.person } : null
  conciergeReply.value = a.reply
  say(a.reply)
}
/*
 * The chat start (#111, chosen 6 Dec): ?chat=1 (from Make it yours, Tell me and
 * "Plan your day") opens the planner as a conversation under the pass: what for
 * (own days), which day, how many, what the day should have. Tiles or words; each
 * answer lands on the pass and the quote engine prices it. "That's it", the last
 * answer or "Show me my day" opens the sky.
 */
const steps = chatSteps({ own: !!own, min: minGuests.value, max: maxGuests.value })
const step = ref<ChatStep | null>(chatting.value ? steps[0]! : null)
const answered = ref<ChatStep[]>([])
const thread = ref<Array<{ from: 'me' | 'buddy', text: string }>>([])
const typing = ref(false)
const exact = ref<{ value: number, min: number, max: number } | null>(null)
const addedInChat = ref(false)
const ask = (s: ChatStep) => chatQuestion(s, { own, occasion: occasionNoun(t.value.name), first: !thread.value.length, added: addedInChat.value, empty: !stops.value.length })
const chatTiles = computed<Array<{ label: string, sub?: string }>>(() => {
  if (step.value === 'what') return whatTiles(own ?? 'day')
  if (step.value === 'when') return whenTiles(todayIso(), t.value.startDay, earliestIn()).map(x => ({ label: x.label, sub: x.sub ?? formatDate(new Date(`${x.date}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) }))
  if (step.value === 'who') return groupTiles(minGuests.value, maxGuests.value)
  if (step.value === 'feel') return feelNow.value
  return []
})
const feelNow = computed(() => feelTiles({ options: options.value ?? [], inPlan: inPlan.value, prefer: t.value.bundle.map(b => b.product), surprise: !!own && !stops.value.length && t.value.bundle.length > 0 }))
function meSay(text: string) {
  thread.value = [...thread.value, { from: 'me', text }]
}
function buddySay(text: string) {
  thread.value = [...thread.value, { from: 'buddy', text }]
}
/**
 * The plan's day can't be booked any more (#863): it moves to the first that can, and I say so (the words are
 * returned). A group's own plan stays as the group has it. Never under an open Book sheet: what it sends again
 * after a lost answer must be the same booking, and the server says when a day has closed; it moves as the sheet closes
 */
function dayGone(): string | null {
  if (groupCode.value || bookOpen.value || date.value >= earliest.value) return null
  const was = longDate.value
  date.value = earliest.value
  const words = `${was} can't be booked any more, so your ${hasStay.value ? 'trip' : 'day'} is now on ${longDate.value}.`
  if (!chatting.value) reply.value = words
  else if (answered.value.includes('when')) buddySay(words)
  return words
}
watch(earliest, () => { dayGone() })
/** On to the next question nobody has answered yet, after a moment of typing */
function nextQuestion(done: ChatStep) {
  if (!answered.value.includes(done)) answered.value = [...answered.value, done]
  const rest = steps.filter(x => !answered.value.includes(x) || (x === 'feel' && done === 'feel'))
  const to = rest[0]
  if (!to) return endChat(true)
  typing.value = true
  setTimeout(() => {
    step.value = to
    buddySay(ask(to))
    typing.value = false
  }, import.meta.client && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 450)
}
async function endChat(spoken: boolean) {
  chatting.value = false
  step.value = null
  exact.value = null
  if (spoken) reply.value = stops.value.length ? 'Here\'s your day. Shape it however you like: tap a stop, drag it, or tell me.' : 'Your day is empty. Fill it any way you like.'
  if (import.meta.client && route.query.chat) await navigateTo({ path: route.path, query: { ...(own ? { own } : {}), ...(together && !stops.value.length ? { together: 1 } : {}) } }, { replace: true })
}
/** What the words add ("a boat cruise, then lunch"). One that names a vehicle, "a minibus to Accra" or "make it a bus", has the ride in it, chosen, on the ride already planned too (#1083); a ride with none named comes at its lowest price */
const VEHICLES_SAID = [['minibus', /mini ?bus/i], ['bus', /\b(bus|buses|coach)\b/i], ['big_car', /big(ger)? cars?\b/i], ['car', /\bcars?\b/i]] as const
const vehicleSaid = (said: string) => VEHICLES_SAID.find(([, words]) => words.test(said))?.[0]
function heard(said: string): Option[] {
  const kind = vehicleSaid(said)
  // The ride on the plan is heard first
  const all = kind ? [...options.value ?? []].sort((a, b) => Number(!!onRide(b.ride)) - Number(!!onRide(a.ride))) : toAdd.value
  const inIt = (ride?: string) => ride && kind ? all.filter(o => o.ride === ride && o.vehicle === kind).sort(byPrice)[0] : undefined
  const found = parseAddStops(said, all, inPlan.value).map(a => all.find(o => o.slug === a)!).map(o => inIt(o.ride) ?? o)
  if (found.length || !kind) return found
  return stops.value.map(s => inIt(rideOf(s.product))).filter((o): o is Option => !!o).slice(0, 1)
}
const withStop = (list: PlanStop[], o: Option, said: string): PlanStop[] => {
  const stop: PlanStop = { product: o.slug, label: o.name, ...(o.vehicle && o.vehicle === vehicleSaid(said) ? { chosen: true as const } : {}) }
  const had = o.ride && list.find(s => rideOf(s.product) === o.ride)
  return had ? list.map(s => s === had ? { ...s, ...stop } : s) : [...list, stop]
}
function addStops(slugs: string[], said = '') {
  const picks = slugs.map(a => (options.value ?? []).find(o => o.slug === a)).filter((o): o is Option => !!o)
  if (!picks.length) return ''
  stops.value = picks.reduce((list, o) => withStop(list, o, said), stops.value)
  addedInChat.value = true
  const names = picks.map(o => lc(o.name))
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!
}
/** "Pick a date" opens the pass's own calendar; the date chosen there answers "which day?" */
const pickingDate = ref(false)
watch(date, () => {
  if (!pickingDate.value || step.value !== 'when') return
  pickingDate.value = false
  meSay(niceDate.value)
  nextQuestion('when')
})
function pickTile(i: number) {
  const s = step.value
  if (!s) return
  if (s === 'what') {
    const tile = whatTiles(own ?? 'day')[i]!
    if (!tile.name) {
      buddySay('Tell me in a few words, below.')
      talkInput.value?.focus()
      return
    }
    ownName.value = tile.name
    meSay(tile.label)
    return nextQuestion('what')
  }
  if (s === 'when') {
    const tile = whenTiles(todayIso(), t.value.startDay, earliestIn())[i]!
    if (!tile.date) {
      pickingDate.value = true
      return openPicker()
    }
    date.value = tile.date
    meSay(`${tile.label}, ${niceDate.value}`)
    return nextQuestion('when')
  }
  if (s === 'who') {
    const tile = groupTiles(minGuests.value, maxGuests.value)[i]!
    meSay(tile.label)
    setWho({ guests: tile.from })
    if (tile.from === tile.to) return nextQuestion('who')
    exact.value = { value: tile.from, min: tile.from, max: tile.to }
    buddySay('Exactly how many?')
    return
  }
  const tile = feelNow.value[i]!
  meSay(tile.done ? 'That\'s it' : tile.surprise ? 'Surprise me' : tile.sub ?? tile.label)
  if (tile.done) return endChat(true)
  if (tile.surprise) {
    stops.value = t.value.bundle.map(b => ({ product: b.product, label: b.label, ...(b.kind === 'stay_night' ? { auto: true } : {}) }))
    addedInChat.value = true
    buddySay(`Here's my plan for it: ${t.value.bundle.map(b => lc(b.label)).join(', ')}.`)
  }
  else if (tile.product) {
    buddySay(`Done: ${addStops([tile.product])}.`)
  }
  nextQuestion('feel')
}
function exactStep(d: number) {
  if (exact.value) exact.value = { ...exact.value, value: Math.min(Math.max(exact.value.value + d, exact.value.min), exact.value.max) }
}
function exactDone(n: number) {
  setWho({ guests: n })
  exact.value = null
  meSay(`${guests.value} of us`)
  nextQuestion('who')
}
/** The guest's own words, typed or said: a name, a day, a group, things to add */
function chatText(text: string) {
  const s = step.value
  said.value = ''
  if (!s || !text.trim()) return
  meSay(text.trim())
  exact.value = null
  const change = parsePlanChange(text, todayIso())
  const got: ChatStep[] = []
  if (change.date && change.date >= earliestIso()) {
    date.value = change.date
    got.push('when')
  }
  const who = setWho(change)
  if (who && (change.guests || change.adults)) got.push('who')
  const added = addStops(heard(text).map(o => o.slug), text)
  if (s === 'what') {
    ownName.value = dayName(text.replace(/\b(on|this|next)\s+\w+day\b.*$/i, '').replace(/,?\s*\b(for\s+)?(\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(of us|people|adults?|children|kids)\b(?!('s|s')?\s+(birthday|party)).*$/i, '')) ?? ownName.value
    got.push('what')
  }
  // Children and a cot don't show on the pass: I say what I caught
  if (who && (change.children != null || change.moreChildren || change.cot != null)) buddySay(`Got it: ${who}.`)
  if (added) buddySay(`Done: ${added}.`)
  for (const g of got.filter(x => x !== s)) if (!answered.value.includes(g)) answered.value = [...answered.value, g]
  if (got.includes(s) || (s === 'feel' && added)) return nextQuestion(s)
  if (s === 'when') buddySay('Which day? Try "Saturday", "next Sunday" or "13 March", or tap one.')
  else if (s === 'who') buddySay(who ? 'And how many of you in all?' : 'How many? Try "6 of us", or tap one.')
  else if (who) buddySay(ask(s))
  else if (!added && !offline.value) void askConcierge(text, r => buddySay(r === cantDoReply() ? 'I can\'t book that yet. Tap one of these, or That\'s it to see your day.' : r))
  else if (!added) buddySay('I can\'t book that yet. Tap one of these, or That\'s it to see your day.')
}
/*
 * Arriving from Tell me with the guest's own words: on an empty day they are what it's for (#111), and on any plan
 * a day or a number in them answers that question, so the next one is asked (#827, D351)
 */
if (chatting.value) {
  const isFor = step.value === 'what'
  if (!fromTellMe || isFor) buddySay(ask(step.value!))
  if (fromTellMe) {
    meSay(fromTellMe)
    if (isFor) {
      ownName.value = dayName(fromTellMe)
      answered.value = ['what']
    }
    const change = readTellMe()
    if (change.date && change.date >= earliestIso() && change.date <= latestIso()) {
      date.value = change.date
      answered.value = [...answered.value, 'when']
    }
    const who = setWho(change)
    if (who && (change.guests || change.adults) && steps.includes('who')) answered.value = [...answered.value, 'who']
    if (who && (change.children != null || change.moreChildren || change.cot != null)) buddySay(`Got it: ${who}.`)
    step.value = steps.find(x => !answered.value.includes(x)) ?? 'feel'
    buddySay(!isFor && step.value === 'when' ? chatQuestion('when', { own, occasion: occasionNoun(t.value.name), first: true }) : ask(step.value))
  }
}
// Each new line comes into view between the pass and the dock, with the tiles that answer it (#826)
const dock = ref<HTMLElement | null>(null)
const chatTop = ref<HTMLElement | null>(null)
const { passUp, showNewest } = usePlannerDock(dock, chatTop, chatting)
useDockSpace(dock, { guess: '16rem', on: () => bookable.value })
watch(() => [thread.value.length, typing.value, exact.value, chatTiles.value.length], () => {
  if (import.meta.client && chatting.value && thread.value.length > 1) nextTick(showNewest)
})
/*
 * Airport pick-ups (#540, D262; canvas "Near you, next", A). A guest starting
 * from Kotoka (the starting-place sheet, or Homecoming when they haven't
 * chosen a place) gets the pick-up as the day's first stop on a fresh plan,
 * and a chip to add it otherwise. Each arrival is its own stop with its own
 * flight, people, children's seats and big bags, and its own car or cars
 * from the quote engine. The flight stays on this phone until booking.
 */
function pickupFrom(list: unknown, groupSize: number, tripNights?: number): { arrivals?: Arrival[] } {
  if (!Array.isArray(list)) return {}
  const kept = list.map(a => cleanArrival(a, { guests: groupSize, nights: tripNights ?? 0, maxBags: plannerRules.value.pickup.maxBags })).filter((a): a is Arrival => !!a).slice(0, plannerRules.value.pickup.maxArrivals)
  return kept.length ? { arrivals: kept } : {}
}
const pickupOption = computed(() => (options.value ?? []).find(o => o.pickup && o.kind === 'transfer') ?? null)
const pickupStop = computed(() => stops.value.find(s => !!s.arrivals?.length && !s.arrivals[0]!.out) ?? null)
/** The drive back for the flight home (#644, D298) */
const dropoffOption = computed(() => (options.value ?? []).find(o => o.dropoff && o.kind === 'transfer') ?? null)
const dropoffStop = computed(() => stops.value.find(s => !!s.arrivals?.[0]?.out) ?? null)
/** Where the guest starts, as Home keeps it on the phone (#131); read after the page loads */
const atAirport = ref(false)
/** …and what it's called, beside a car that leaves from Accra (#889, D382) */
const startsFrom = ref<NearFrom | null>(null)
onMounted(() => {
  let chosen: { slug?: unknown } | null = null
  try {
    const raw = localStorage.getItem(NEAR_FROM_KEY)
    chosen = JSON.parse(raw ?? 'null')
    startsFrom.value = keptPlace(raw)
  }
  catch { /* nothing kept */ }
  atAirport.value = startsAtAirport(typeof chosen?.slug === 'string' ? chosen.slug : null, !!chosen, slug.value)
})
const elsewhere = computed(() => startsFrom.value && !inAccra(startsFrom.value, plannerRules.value.road.accraKm) ? startsFrom.value : null)
/** Landing at Kotoka with no pick-up yet: offer one */
const offerPickup = computed(() => (atAirport.value || groupFlights.value.in.length > 0) && bookable.value && !!pickupOption.value && !pickupStop.value && !chatting.value)
/** Someone who flew in may fly home: offered, never added, since not everyone leaves when the trip ends */
const offerDropoff = computed(() => (atAirport.value || !!pickupStop.value || groupFlights.value.out.length > 0) && bookable.value && !!dropoffOption.value && !dropoffStop.value && !chatting.value)
function addDropoff() {
  const o = dropoffOption.value
  if (!o || dropoffStop.value) return
  shape([...stops.value.filter(s => s.product !== o.slug), { product: o.slug, label: o.name, arrivals: startingFlights(true) }], groupFlights.value.out.length ? 'Your drive to the airport is last, with the flights your group gave.' : 'Your drive to the airport is last. Add your flight number and when it leaves, and I\'ll work out when the car has to go.')
}
/** The occasion's drive from Accra: a guest landing at Kotoka is picked up at the airport instead */
const fromAccraStop = (s: PlanStop) => kindOf({ product: s.product, label: s.label, kind: infoFor(s.product).kind }) === 'transfer' && /accra/i.test(`${s.product} ${s.label}`) && !optionFor(s.product)?.pickup && !optionFor(s.product)?.dropoff
function addPickup(say = true): string | null {
  const o = pickupOption.value
  if (!o || pickupStop.value) return null
  const swapped = stops.value.find(fromAccraStop)
  // First on the day: the layout puts it there; the whole group on one flight until the guest says otherwise
  const next = [{ product: o.slug, label: o.name, arrivals: startingFlights(false) }, ...stops.value.filter(s => s.product !== o.slug && !fromAccraStop(s))]
  const why = swapped ? ` I took out ${lc(swapped.label)}, since you're starting from the airport.` : ''
  if (say) shape(next, `Your airport pick-up is first.${why} ${groupFlights.value.in.length ? 'It has the flights your group gave.' : 'Add your flight number and when it lands, and I\'ll time the day from there.'}`)
  else stops.value = next
  return why
}
/* On a fresh plan, once the products are in, a guest landing at Kotoka starts with the pick-up */
let pickupTried = false
watch([ready, pickupOption, atAirport], () => {
  if (pickupTried || !ready.value || !pickupOption.value || !atAirport.value || chatting.value || groupCode.value) return
  pickupTried = true
  if (!freshPlan.value) return
  const why = addPickup(false)
  reply.value = `You're landing at Kotoka, so your airport pick-up is first.${why ?? ''} Add your flight number and when it lands.`
})
/* However it got into the plan (a door, the chat, Add by kind), a pick-up asks for its flight: it starts with one arrival */
watch([stops, options], () => {
  const bare = stops.value.find(s => !s.arrivals?.length && !!(optionFor(s.product)?.pickup || optionFor(s.product)?.dropoff))
  if (bare) stops.value = stops.value.map(s => s === bare ? { ...s, arrivals: startingFlights(!!optionFor(s.product)?.dropoff) } : s)
})
/* Children's seats: the ride's vehicle with the most sets the limit, and a stop with too few moves to the cheapest that has them (#1083) */
const seatsIn = (o?: Option) => (o?.pickup ?? o?.dropoff)?.childSeats ?? null
const shortOfSeats = (s: PlanStop, o?: Option) => !!s.arrivals?.some(a => a.childSeats > (seatsIn(o) ?? a.childSeats))
const mostSeats = (product: string) => {
  const all = (options.value ?? []).filter(o => o.slug === product || (o.ride && o.ride === rideOf(product))).map(seatsIn)
  return all.includes(null) ? null : Math.max(...all as number[])
}
watch([stops, options], () => {
  for (const s of stops.value) {
    if (!shortOfSeats(s, optionFor(s.product))) continue
    const o = (options.value ?? []).filter(x => x.ride && x.ride === rideOf(s.product) && !shortOfSeats(s, x)).sort(byPrice)[0]
    if (!o) continue
    stops.value = inVehicle(s.product, { product: o.slug, name: o.name })
    reply.value = `Changed to ${lc(o.name)}, which has the children's seats.`
  }
})
function setArrival(product: string, i: number, a: Arrival) {
  stops.value = stops.value.map(s => s.product === product && s.arrivals ? { ...s, arrivals: s.arrivals.map((x, n) => n === i ? a : x) } : s)
}
function addArrival(product: string) {
  const s = stops.value.find(x => x.product === product)
  if (!s?.arrivals) return
  if (s.arrivals.length >= plannerRules.value.pickup.maxArrivals) {
    reply.value = `That's ${plannerRules.value.pickup.maxArrivals} flights, the most one ${s.arrivals[0]!.out ? 'drop-off' : 'pick-up'} takes. Use Ask a person at the top for more.`
    return
  }
  const taken = s.arrivals.reduce((n, a) => n + a.people, 0)
  if (taken >= guests.value) {
    // Everyone is already on a flight: the newcomer makes the group bigger
    if (guests.value >= maxGuests.value) {
      reply.value = 'Everyone in the group is already on a flight. Take someone off another flight first.'
      return
    }
    setGuests(guests.value + 1)
  }
  shape(stops.value.map(x => x.product === product && x.arrivals ? { ...x, arrivals: [...x.arrivals, { ...anotherArrival(x.arrivals.at(-1)?.day, !!x.arrivals[0]!.out), ...(x.arrivals.some(a => a.share) ? { share: true as const } : {}) }] } : x), s.arrivals.some(a => a.share) ? 'Another arrival: add their flight and when it lands. They share cars if they land close enough.' : s.arrivals[0]!.out ? 'Another flight home: add its number and when it leaves. They get their own car.' : 'Another arrival: add their flight and when it lands. They get their own car.')
}
/** Flights landing close together share cars, or each has its own again (#737, D333): only when the guest says so */
function shareCars(product: string, on: boolean) {
  shape(stops.value.map(s => s.product === product && s.arrivals ? { ...s, arrivals: s.arrivals.map(({ share: _s, ...a }) => on ? { ...a, share: true as const } : a) } : s), on ? 'Flights landing close together share cars now. Each card says who waits, and for how long.' : 'Each flight has its own car again.')
}
function removeArrival(product: string, i: number) {
  const s = stops.value.find(x => x.product === product)
  if (!s?.arrivals) return
  if (s.arrivals.length <= 1) return remove(product)
  shape(stops.value.map(x => x.product === product && x.arrivals ? { ...x, arrivals: x.arrivals.filter((_, n) => n !== i) } : x), s.arrivals[0]!.out ? 'Took that flight off the drop-off.' : 'Took that arrival off the pick-up.')
}
/* A smaller group: the arrivals keep within it, the last ones giving way first */
watch(guests, (n) => {
  for (const s of [pickupStop.value, dropoffStop.value]) if (s) keepWithin(s, n)
})
function keepWithin(s: PlanStop, n: number) {
  if (!s.arrivals) return
  let over = s.arrivals.reduce((t, a) => t + a.people, 0) - n
  if (over <= 0) return
  const list = [...s.arrivals]
  for (let i = list.length - 1; i >= 0 && over > 0; i--) {
    const cut = Math.min(over, list[i]!.people - (i === 0 ? 1 : 0))
    if (cut >= list[i]!.people) {
      over -= list[i]!.people
      list.splice(i, 1)
      continue
    }
    const people = list[i]!.people - cut
    list[i] = { ...list[i]!, people, childSeats: Math.min(list[i]!.childSeats, people) }
    over -= cut
  }
  stops.value = stops.value.map(x => x.product === s.product ? { ...x, arrivals: list } : x)
}
/** How many more one arrival can take: the group less everyone on the other arrivals */
const roomOn = (product: string, i: number) => {
  const list = stops.value.find(x => x.product === product)?.arrivals ?? []
  return Math.max(1, guests.value - list.reduce((n, a, k) => k === i ? n : n + a.people, 0))
}
const arrivalOf = (item: StopItem) => item.arrival != null ? stops.value.find(x => x.product === item.product)?.arrivals?.[item.arrival] ?? null : null
/** The add-another button goes under the last arrival on the day, whichever it is */
const lastArrival = (item: StopItem) => item.arrival != null && [...day.value].reverse().find((i): i is StopItem => i.type === 'stop' && i.product === item.product && i.arrival != null)?.arrival === item.arrival
/** A flight home can be the morning after the last day (#644) */
const homeDays = computed(() => Array.from({ length: lastDay.value + 2 }, (_, d) => ({ day: d, label: d > lastDay.value ? `${dateAfter(d)}, the morning after` : dateAfter(d) })))
const homeProblem = (product: string, a: Arrival) => {
  const car = carOf(product, a)
  return car ? departureProblem(car, lastDay.value) : null
}
const arrivalDays = computed(() => hasStay.value ? Array.from({ length: nights.value + 1 }, (_, d) => ({ day: d, label: dateAfter(d) })) : null)
/** The landing time on the guest's own clock, when it isn't Ghana's */
const zone = ref<string | null>(null)
// Read when the first landing time is there, not as the page opens: building an Intl formatter costs a phone about 50 ms (docs/code/30)
watch(() => ready.value && stops.value.some(s => s.arrivals?.some(a => a.at)), (timed) => {
  if (!timed || zone.value) return
  try {
    zone.value = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null
  }
  catch { /* no zone */ }
})
function theirClock(a: Arrival): string | null {
  if (!a.at || !zone.value) return null
  const when = new Date(`${date.value}T${a.at}:00Z`)
  when.setUTCDate(when.getUTCDate() + (a.day ?? 0))
  const h = hoursFromGhana(zone.value, when)
  return h ? toClock(toMinutes(a.at) + h * 60) : null
}
/** What's still missing before the pick-up can be booked */
const pickupMissing = computed(() => [pickupStop.value, dropoffStop.value].some(s => s?.arrivals?.some(a => arrivalMissing(a) || homeProblem(s.product, a))))

/*
 * Book (#311): the sheet loads only when tapped. Guests see Book once booking opens;
 * until then a signed-in sys-admin does too, to test on staging (D69).
 */
const staff = ref(false)
onMounted(() => {
  if (config.bookingOpen) return
  $fetch<{ user?: { role?: string } } | null>('/api/auth/get-session').then((s) => { staff.value = s?.user?.role === 'sys-admin' }).catch(() => {})
})
const canBook = computed(() => (config.bookingOpen || staff.value) && !!quote.value && quote.value.bookable && stops.value.length > 0 && !pricing.value && !pickupMissing.value)
const bookOpen = ref(false)
watch([vehicles, bookOpen], lowestVehicle)
/** Book; for a group, first that its cars are in the saved plan (booking takes that) and that nobody has changed a flight meanwhile (#644) */
async function openBook() {
  if (groupCode.value) {
    groupNote.value = null
    const unsaved = stops.value.find(s => s.arrivals?.length && !groupSaved.value.includes(s.product))
    const v = unsaved ? null : await useGroupApi(groupCode.value).get().catch(() => null)
    if (unsaved) groupNote.value = `${unsaved.label} isn't in the group's plan yet. Tap Save for the group, then open it again to book.`
    else if (v && !('same' in v) && JSON.stringify(flightsGiven(v)) !== JSON.stringify(groupFlights.value)) {
      groupFlights.value = flightsGiven(v)
      stops.value = stops.value.map(s => s.arrivals?.length ? { ...s, arrivals: startingFlights(!!s.arrivals[0]!.out).map(a => s.arrivals!.some(x => x.share) ? { ...a, share: true as const } : a) } : s)
      groupNote.value ??= 'Someone changed their flight, so I\'ve put everyone\'s in again. Check them, then book.'
    }
    // The booking takes the plan's wishes as saved: any written or taken off here are saved first (#868)
    const changed = wishChange(groupWishes.value, wishes.value)
    if (!groupNote.value && changed) {
      try {
        await useGroupApi(groupCode.value).act({ do: 'wishes', wishes: changed })
        groupWishes.value = [...wishes.value]
      }
      catch (e) {
        groupNote.value = groupError(e)
      }
    }
    if (groupNote.value) {
      reply.value = groupNote.value
      return
    }
  }
  // Laid out at a time its partner doesn't run, or that has no room: say so, never book another time for them (#734)
  const off = day.value.find((i): i is StopItem => i.type === 'stop' && i.kind !== 'transfer' && i.kind !== 'add_on' && departuresOf(i.product).length > 1 && !lineFor(i.product)!.startTimes.includes(i.start))
  if (off) {
    reply.value = `${off.label} can't start at ${off.start}. ${off.clash ? `${off.clash}. ` : ''}Pick another time or take something out, then book.`
    return
  }
  bookOpen.value = true
}
const bookTitle = computed(() => own ? (ownName.value ?? ownTitle(own)) : t.value.name)
const bookWhen = computed(() => `${longDate.value}${hasStay.value ? `, ${nights.value === 1 ? '1 night' : `${nights.value} nights`}` : ''} · ${guests.value === 1 ? '1 person' : `${guests.value} people`}`)
const bookLines = computed(() => day.value.filter((i): i is StopItem => i.type === 'stop').map(i => ({ time: i.start, label: i.label, partner: infoFor(i.product).partnerName, day: hasStay.value && i.day ? dateAfter(i.day) : null })))
/** The departure at its laid-out time, where the partner runs more than one (holds, D69) */
const departuresOf = (product: string) => [...new Set([...(lineFor(product)?.startTimes ?? []), ...(lineFor(product)?.fullTimes ?? [])])]
const bookTimes = computed(() => Object.fromEntries(day.value.filter((i): i is StopItem => i.type === 'stop' && departuresOf(i.product).length > 1 && departuresOf(i.product).includes(i.start)).map(i => [i.product, i.start])))
const tailStops = computed(() => {
  const all = day.value.filter((i): i is StopItem => i.type === 'stop')
  return { shown: all.slice(-3), more: Math.max(all.length - 3, 0) }
})
const talk = (text: string) => chatting.value ? chatText(text) : applyChange(text)
const speech = useSpeech(text => talk(text))

/* Take the plan with you (#96): a link that opens the same plan, and the day in the calendar */
const shareText = computed(() => `My plan for ${anOccasion(t.value.name)} on ${niceDate.value}: ${stops.value.filter(s => !s.auto).map(s => lc(s.label)).slice(0, 4).join(', ') || 'have a look'}.`)
const shareUrl = () => planShareUrl(location.origin, slug.value, layoutStops.value.map(s => ({ product: s.product, day: hasStay.value ? s.day : undefined, kind: kindOf(s) })), { date: date.value, guests: guests.value, nights: hasStay.value ? nights.value : undefined })
function onShared(how: 'sheet' | 'copied' | 'whatsapp') {
  if (how === 'sheet') reply.value = 'Sent. Whoever opens it gets this plan to shape for themselves, with prices fresh from me.'
}
function addToCalendar() {
  const places = Object.fromEntries((options.value ?? []).map(o => [o.slug, o.meetingPoint ?? null]))
  const events = calendarEvents(day.value, date.value, { nights: hasStay.value ? nights.value : undefined, places, checkOut: toClock(plannerRules.value.day.checkOut) })
  const ics = buildIcs(events, {
    name: `${t.value.name}, ${niceDate.value}`,
    uid: `${slug.value}-${date.value}`,
    brand: { name: appName },
    url: shareUrl(),
    note: `Planned on ${appName}. Times are my suggestions until you book and each partner confirms theirs.`
  })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  a.download = `${slug.value}-${date.value}.ics`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  reply.value = `Your ${hasStay.value ? 'trip' : 'day'} is in a calendar file: open it to add ${events.length === 1 ? 'it' : `all ${events.length} parts`} to your calendar. If the plan changes, add it again.`
}

useSeoMeta({ title: () => own ? `${ownTitle(own)}, your way · ${appName}` : `Plan your ${occasionNoun(t.value.name)} · ${appName}`, robots: 'noindex', description: () => `Plan ${anOccasion(t.value.name)}, priced in cedis as you shape it.` })
useHead({ titleTemplate: null })
</script>

<template>
  <div v-if="theme" class="mx-auto max-w-2xl px-4 pb-6 font-sans">
    <div class="flex items-center justify-between gap-3 pt-4 text-sm">
      <NuxtLink v-if="own" to="/" class="font-semibold hover:underline">Back home</NuxtLink>
      <NuxtLink v-else :to="occasionPath(t.slug)" class="font-semibold hover:underline">Back to {{ t.name }}</NuxtLink>
      <button v-if="chatting" type="button" class="font-semibold underline underline-offset-2" @click="endChat(true)">Show me my day</button>
      <span v-else-if="groupCode" class="text-theme-muted">The group's plan</span>
      <span v-else-if="saved" class="text-theme-muted">Saved on this phone</span>
    </div>
    <!-- A shared plan (#99): an organiser changing or booking it -->
    <div v-if="groupCode" class="group-bar mt-3" role="region" aria-label="The group's plan">
      <p class="text-sm"><b>You're changing the group's plan.</b> Everyone sees it once you save. Book from here when it's ready: booking takes the plan as saved for the group, and then everyone can pay their own share.</p>
      <p v-if="groupNamed" class="mt-1 text-sm">{{ groupNamed === 1 ? '1 person is' : `${groupNamed} people are` }} on the list of who's coming, so the group can't be smaller. How many go on each stop follows their choices.</p>
      <p v-if="groupNote" class="mt-1 text-sm font-semibold text-ds-danger" role="alert">{{ groupNote }}</p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button type="button" class="group-save" :disabled="groupSaving" @click="saveForGroup">{{ groupSaving ? 'Saving…' : 'Save for the group' }}</button>
        <NuxtLink :to="`/g/${groupCode}`" class="cal-btn">Back without saving</NuxtLink>
      </div>
    </div>

    <template v-if="!bookable">
      <DsTicket variant="filled" class="pass mt-4">
        <div class="pass-main">
          <p class="text-[0.8125rem] font-semibold opacity-95">Coming soon</p>
          <h1 class="mt-1 font-heading text-2xl font-extrabold">{{ t.name }}</h1>
        </div>
      </DsTicket>
      <p class="mt-6">I can't plan this one yet. <NuxtLink :to="occasionPath(t.slug)" class="font-semibold text-theme-accent underline">Join the list</NuxtLink> and I'll tell you when it opens.</p>
    </template>

    <template v-else>
      <!-- Boarding pass: what, when, how many -->
      <!-- In the chat the pass stays in view, so every answer is seen landing (#111) -->
      <div ref="chatTop" :class="{ 'chat-top': chatting }" :style="chatting ? { '--pass-up': `${passUp}px` } : undefined">
      <DsTicket as="section" variant="filled" stub="end" class="pass mt-4" :aria-label="hasStay ? 'Your trip' : 'Your day'">
        <div class="pass-main">
          <p class="text-[0.8125rem] font-semibold opacity-95">{{ own ? (ownName ? ownTitle(own) : 'Build your own') : shaped ? 'Your version of' : hasStay ? 'Your trip' : 'Your day out' }}</p>
          <h1 class="mt-0.5 font-heading text-2xl font-extrabold leading-tight sm:text-3xl">{{ own ? (ownName ?? ownTitle(own)) : t.name }}</h1>
          <p v-if="t.content.tagline && !shaped && !own" class="mt-2 text-sm opacity-90">{{ t.content.tagline }}</p>
          <p v-if="towns.length > 1" class="mt-2 text-sm font-bold" data-towns>{{ towns.join(', ') }}</p>
          <button v-if="shaped && (stops.length || !own) && !chatting" type="button" class="mt-2 text-sm font-semibold underline underline-offset-2" @click="startOver">{{ own ? 'Clear my day' : 'Start over' }}</button>
          <!-- Keep or skip (#111): build your own from the ideas (an empty own day offers it below) -->
          <NuxtLink v-if="(!own || stops.length) && !chatting" :to="ideasLink" class="mt-2 block text-sm font-semibold underline underline-offset-2">{{ own ? 'Add from ideas' : 'Build your own from ideas' }}</NuxtLink>
        </div>
        <template #stub>
          <div class="pass-stub">
            <label class="stub-field">
              <span class="stub-label">When</span>
              <span class="stub-value">{{ niceDate }}</span>
              <input ref="dateInput" v-model="date" type="date" :min="earliestIso()" :max="latestIso()" class="stub-date" aria-label="Choose the date" @click="openPicker">
            </label>
            <div class="stub-field">
              <span class="stub-label">Who</span>
              <span class="flex items-center gap-1.5">
                <button type="button" class="stub-step" :disabled="guests <= minGuests" aria-label="One fewer person" @click="setGuests(guests - 1)"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></button>
                <span class="stub-value tabular-nums" aria-live="polite">{{ guests }}</span>
                <button type="button" class="stub-step" :disabled="guests >= maxGuests" aria-label="One more person" @click="setGuests(guests + 1)"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8M6 2v8" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></button>
              </span>
            </div>
            <div v-if="hasStay" class="stub-field">
              <span class="stub-label">Nights</span>
              <span class="flex items-center gap-1.5">
                <button type="button" class="stub-step" :disabled="nights <= 1" aria-label="One night fewer" @click="setNights(nights - 1)"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></button>
                <span class="stub-value tabular-nums" aria-live="polite">{{ nights }}</span>
                <button type="button" class="stub-step" :disabled="nights >= 14" aria-label="One more night" @click="setNights(nights + 1)"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8M6 2v8" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></button>
              </span>
            </div>
          </div>
        </template>
      </DsTicket>

      <!-- The chat start (#111): the ticket stands alone; the day so far (the last three) in an outlined box under it, then the conversation -->
      <ol v-if="chatting" class="pass-tail" aria-label="Your day so far">
        <li v-for="item in tailStops.shown" :key="item.product" class="slot"><b class="w-12 shrink-0 tabular-nums">{{ item.start }}</b>{{ item.label }}</li>
        <li v-if="tailStops.more" class="slot is-more">and {{ tailStops.more }} more</li>
        <li v-if="!stops.length" class="slot is-empty">Nothing yet: your answers fill it</li>
      </ol>
      </div>
      <p v-if="awayFromTo" class="mt-3 text-sm" data-away>{{ awayFromTo.words }} <NuxtLink to="/stays" class="inline-flex min-h-11 items-center font-bold underline underline-offset-2">See stays near {{ awayFromTo.town }}</NuxtLink></p>
      <template v-if="chatting">
        <PlanChat :thread="thread" :tiles="chatTiles" :question="thread.at(-1)?.text ?? ''" :typing="typing" :exact="exact" @pick="pickTile" @step="exactStep" @exact="exactDone" />
      </template>
      <template v-else>
      <!-- What matters for the stay (#207): taps, not a form -->
      <div class="matters mt-3" role="group" aria-label="What matters for where you sleep">
        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Spend">
          <span class="matters-label">Spend</span>
          <button v-for="x in SPENDS" :key="x.key" type="button" class="matter" :aria-pressed="spend === x.key" @click="spend = spend === x.key ? null : x.key">{{ x.label }}</button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Feel">
          <span class="matters-label">Feel</span>
          <button v-for="x in FEELS" :key="x.key" type="button" class="matter" :aria-pressed="feel === x.key" @click="feel = feel === x.key ? null : x.key">{{ x.label }}</button>
        </div>
      </div>

      <p v-if="quote && !quote.bookable" class="mt-4 rounded-ds-l bg-ds-surface-tint p-3 text-sm font-semibold" role="status">
        Some stops are closed or full on {{ longDate }}. Try another day.
      </p>
      <p v-if="quoteError" class="mt-4 rounded-ds-l bg-ds-surface-muted p-3 text-sm" role="status">{{ quoteError }}</p>
      <div v-if="offerPickup" class="pick-offer mt-4" role="region" aria-label="Airport pick-up">
        <span><b>Landing at Kotoka?</b> I'll put your pick-up first and time the day from your flight.</span>
        <button type="button" class="chip is-main" @click="addPickup()">Add the pick-up</button>
      </div>
      <div v-if="offerDropoff" class="pick-offer mt-4" role="region" aria-label="Airport drop-off">
        <span><b>Flying home after?</b> I'll put the drive to the airport last and leave in time for your flight.</span>
        <button type="button" class="chip is-main" @click="addDropoff()">Add the drop-off</button>
      </div>
      <p v-if="quote?.company" class="mt-4 rounded-ds-l bg-ds-surface-tint p-3 text-sm" role="status">Booking for <b>{{ quote.company.name }}</b>: {{ quote.company.carded ? 'the total has its agreed prices for the stops it agreed, and' : 'none of these stops has an agreed price that day, but' }} the booking is in its name.</p>
      <p v-if="stops.length" class="mt-5 text-sm text-theme-muted">Tap a stop to swap or remove it. To change its time, tap the time beside it, or hold the <span class="inline-flex align-text-bottom text-theme-ink"><PlanHand :size="16" /></span> and drag.</p>

      <!-- The day against the sky -->
      <section class="sky-wrap mt-3" :aria-label="`Your ${hasStay ? 'trip' : 'day'}, from ${longDate}`">
        <div class="sky" aria-hidden="true" />
        <ol class="relative">
          <li v-for="(item, n) in day" :key="item.type === 'stop' ? `${rowKey(item.product)}${item.arrival != null ? `#${item.arrival}` : ''}` : item.type === 'day' ? `day-${item.day}` : item.type === 'travel' ? `travel-${n}-${item.start}` : `${item.type}-${item.type === 'end' || item.type === 'night' ? item.at : item.start}`" class="row" :class="{ 'is-day': item.type === 'day', 'is-lifted': item.type === 'stop' && drag?.product === item.product }">
            <!-- The time beside a stop that can move is a button: change it without dragging (#187) -->
            <button v-if="item.type === 'stop' && movable(item)" type="button" class="hour hour-btn" :aria-label="`${item.label} starts at ${item.start}. Change the time`" @click="openStop(item, 'time')">
              {{ drag?.product === item.product ? dragTo : item.start }}<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </button>
            <span v-else class="hour">{{ item.type === 'stop' ? item.start : item.type === 'end' || item.type === 'night' ? item.at : item.type === 'gap' ? item.start : item.type === 'travel' && item.label.startsWith('Check out') ? item.start : '' }}</span>
            <!-- An airport pick-up's arrival (#540, D262): its flight, people, seats and bags, and its car -->
            <template v-if="item.type === 'stop' && item.arrival != null && arrivalOf(item)">
              <span class="node" aria-hidden="true" />
              <div class="pick-wrap">
                <LazyPickupArrival
                  :arrival="arrivalOf(item)!"
                  :index="item.arrival"
                  :label="item.label"
                  :partner-name="infoFor(item.product).partnerName"
                  :max-people="roomOn(item.product, item.arrival)"
                  :child-seats-max="mostSeats(item.product)"
                  :amount-pesewas="lineFor(item.product, item.arrival)?.amountPesewas ?? null"
                  :note="lineFor(item.product, item.arrival)?.note ?? null"
                  :pricing="pricing"
                  :days="arrivalOf(item)!.out ? homeDays : arrivalDays"
                  :on-day="arrivalOf(item)!.out ? homeDay(arrivalOf(item)!) : undefined"
                  :car-at="carOf(item.product, arrivalOf(item)!)?.at ?? null"
                  :problem="noCar(item) ?? homeProblem(item.product, arrivalOf(item)!)"
                  :max-bags="plannerRules.pickup.maxBags"
                  :their-time="theirClock(arrivalOf(item)!)"
                  @change="a => setArrival(item.product, item.arrival!, a)"
                  @remove="removeArrival(item.product, item.arrival!)"
                />
                <LazyVehiclePick v-if="lastArrival(item) && vehicles[item.product]" class="mt-2" :choices="vehicles[item.product]!" :current="item.product" @pick="to => pickVehicle(item.product, to)" />
                <LazyPickupShare v-if="lastArrival(item) && !arrivalOf(item)!.out && stops.find(s => s.product === item.product)!.arrivals!.length > 1" :arrivals="stops.find(s => s.product === item.product)!.arrivals!" :seats="optionFor(item.product)?.maxGuests ?? null" :pickup="optionFor(item.product)?.pickup ?? null" :minutes="plannerRules.pickup.shareMinutes" class="mt-2" @share="on => shareCars(item.product, on)" />
                <button v-if="lastArrival(item)" type="button" class="add-arrival mt-2" @click="addArrival(item.product)">
                  <span class="block font-bold">+ Someone else {{ arrivalOf(item)!.out ? 'flies home on another flight' : 'lands at another time' }}</span>
                  <span class="block text-[0.8125rem] text-theme-muted">Each {{ arrivalOf(item)!.out ? 'flight' : 'arrival' }} gets its own line on the plan, and its own car unless they share.</span>
                </button>
              </div>
            </template>
            <template v-else-if="item.type === 'stop'">
              <span class="node" :class="{ 'is-clash': item.clash }" aria-hidden="true" />
              <div class="card" :class="{ 'is-addon': item.kind === 'add_on', 'is-dragging': drag?.product === item.product, 'is-clash': item.clash, 'is-locked': unavailable(item.product) }" :style="drag?.product === item.product ? { transform: `translateY(${drag.dy}px)` } : undefined">
                <button type="button" class="card-tap" :aria-label="unavailable(item.product) ? `${item.label}, ${unavailableWhy(item.product)}. Swap or remove` : `${item.label}, ${item.start}. Move, swap or remove`" @click="openStop(item)" />
                <div class="flex items-start gap-2">
                  <div v-if="item.kind !== 'add_on' && photoFor(item.product)" class="thumb"><ProductPhoto :photo="photoFor(item.product)" sizes="3.5rem" decorative /></div>
                  <div class="min-w-0 flex-1">
                    <p class="font-bold">{{ item.label }}<span v-if="conciergeNew.includes(item.product)" class="concierge-new">New</span></p>
                    <p class="mt-0.5 text-[0.8125rem] text-theme-muted">
                      <template v-if="infoFor(item.product).partnerName">{{ infoFor(item.product).partnerName }}</template>
                      <template v-if="infoFor(item.product).partnerName && hours(infoFor(item.product).durationMinutes)">, </template>
                      <template v-if="hours(infoFor(item.product).durationMinutes)">{{ hours(infoFor(item.product).durationMinutes) }}</template>
                      <template v-if="!infoFor(item.product).partnerName && lineFor(item.product)?.note">{{ lineFor(item.product)!.note }}</template>
                      <template v-if="stops.find(x => x.product === item.product)?.guests">, for {{ stops.find(x => x.product === item.product)!.guests }}</template>
                    </p>
                    <p v-if="elsewhere && fromAccraStop(item)" class="mt-1 text-[0.8125rem]" data-starts-from><template v-if="elsewhere.name !== UNNAMED">You start {{ startWords(elsewhere) }}. </template>This car leaves from Accra: to be collected closer, use Ask a person at the top.</p>
                    <p v-if="item.kind === 'stay_night' && stayWhy(item.product)" class="mt-1 text-[0.8125rem]"><b>I picked it:</b> {{ stayWhy(item.product) }}. Tap to see others{{ onMap.length ? ' near your stops' : '' }}.</p>
                    <p v-if="item.kind === 'stay_night' && stayStops[0]?.product === item.product && roomierLine(currentStay)" class="mt-1 text-[0.8125rem]">{{ roomierLine(currentStay) }} <button type="button" class="relative z-[1] font-semibold underline" @click.stop="chooseStay(roomierOption(currentStay)!)">Take it</button></p>
                  </div>
                  <span v-if="movable(item)" class="grip" aria-hidden="true" title="Hold and drag to change the time" @pointerdown.prevent="grab($event, item)" @pointermove="dragMove" @pointerup="drop" @pointercancel="drag = null"><PlanHand /></span>
                </div>
                <LazyVehiclePick v-if="vehicles[item.product]" class="mt-3" :choices="vehicles[item.product]!" :current="item.product" @pick="to => pickVehicle(item.product, to)" />
                <div v-if="unavailable(item.product)" class="locked">
                  <p class="font-semibold text-ds-danger">{{ unavailableWhy(item.product) }}. {{ needsNights(item.product) ? `I can't book it for ${nights === 1 ? '1 night' : `${nights} nights`}.` : 'I can\'t book it that day.' }}</p>
                  <p class="mt-2 flex flex-wrap gap-2">
                    <button v-if="needsNights(item.product)" type="button" class="chip is-main" @click="setNights(needsNights(item.product)!)">Make it {{ needsNights(item.product) }} nights</button>
                    <button v-else-if="hasStay && !fixed(kindOf(item))" type="button" class="chip is-main" @click="openStop(item)">Another day</button>
                    <button v-else type="button" class="chip is-main" @click="openPicker">Change the day</button>
                    <button type="button" class="chip" @click="remove(item.product)">Remove it</button>
                  </p>
                </div>
                <div v-if="hintOpen && firstMovable === item.product && !drag" class="hint" role="note">
                  <span class="hint-hand" aria-hidden="true"><PlanHand :size="22" /></span>
                  <p class="text-sm"><b>Changing a time?</b> Hold the hand and drag, or tap the time on the left.</p>
                  <button type="button" class="hint-ok" @click="dismissHint">Got it</button>
                </div>
                <p v-else-if="item.clash" class="mt-2 text-sm font-semibold text-ds-danger">{{ item.clash }}</p>
                <p v-if="!item.clash && goneTimes(item.product)" class="mt-2 text-[0.8125rem] text-theme-muted">{{ goneTimes(item.product) }}.</p>
                <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <template v-if="lineFor(item.product)?.amountPesewas != null">
                    <b>{{ formatCedis(lineFor(item.product)!.amountPesewas) }}</b>
                    <span v-if="nightsWords(item.product)" class="text-[0.8125rem] text-theme-muted">{{ nightsWords(item.product) }}</span>
                    <span v-else-if="lineFor(item.product)!.units && lineFor(item.product)!.units! > 1" class="text-[0.8125rem] text-theme-muted">{{ lineFor(item.product)!.unitLabel }}<template v-if="lineFor(item.product)!.unitPricePesewas != null"> × {{ formatCedis(lineFor(item.product)!.unitPricePesewas) }}</template></span>
                  </template>
                  <span v-else-if="lineFor(item.product)" class="pill tbc">Price to confirm</span>
                  <span v-else-if="pricing" class="text-[0.8125rem] text-theme-muted">Pricing…</span>
                  <span v-if="lineFor(item.product) && (lineFor(item.product)!.amountPesewas != null || lineFor(item.product)!.availability === 'closed' || lineFor(item.product)!.availability === 'full')" class="pill" :class="AVAILABILITY[lineFor(item.product)!.availability].tone">{{ availabilityWords(item.product) }}</span>
                  <span v-if="item.pinned && !item.clash" class="pill mine">Your time</span>
                </div>
              </div>
            </template>
            <p v-else-if="item.type === 'travel'" class="travel">{{ item.label }}</p>
            <p v-else-if="item.type === 'day'" class="day-head">{{ dateAfter(item.day) }}<span v-if="item.day === nights" class="font-semibold text-theme-muted">, the day you leave</span></p>
            <template v-else-if="item.type === 'night'">
              <span class="node is-night" aria-hidden="true" />
              <p class="end">{{ item.label }}<span v-if="item.nights > 1" class="block text-sm font-normal text-theme-muted">{{ dateAfter(0) }} to {{ dateAfter(item.nights) }}</span></p>
            </template>
            <button v-else-if="item.type === 'gap'" type="button" class="gap" @click="openGap(item)">
              <span class="block font-bold">{{ gapLine(n) }}</span>
              <span class="mt-0.5 block text-[0.8125rem] text-theme-muted">Time to slow down, or tap to add something.</span>
            </button>
            <template v-else-if="item.type === 'end'">
              <span class="node is-end" aria-hidden="true" />
              <div class="end">
                <p>{{ item.label }}</p>
                <p v-if="item.note" class="mt-1 text-sm font-semibold text-ds-danger">{{ item.note }}</p>
              </div>
            </template>
          </li>
        </ol>
        <div v-if="wishes.length" class="ml-[5.25rem] mt-2 rounded-ds-l bg-ds-surface-muted p-3 text-sm">
          <p class="font-bold">Your wishes for your host</p>
          <ul class="mt-1 space-y-1">
            <li v-for="w in wishes" :key="w.at + w.text" class="flex items-start justify-between gap-2">
              <span><span class="font-semibold tabular-nums">{{ w.at }}</span> {{ w.text }}</span>
              <button type="button" class="shrink-0 text-theme-muted underline" :aria-label="w.at ? `Remove the wish at ${w.at}` : `Remove: ${w.text}`" @click="dropWish(w)">Remove</button>
            </li>
          </ul>
        </div>
        <p v-if="!stops.length && !own" class="ml-[5.25rem] text-sm">Your day is empty. <button type="button" class="font-semibold underline" @click="startOver">Start over</button> with my plan.</p>
        <!-- Build your own (#111): three ways to fill an empty day -->
        <div v-if="!stops.length && own" class="own-empty ml-[5.25rem]">
          <h2 class="font-heading text-xl font-extrabold tracking-[-0.01em]">Your day is empty. Let's fill it.</h2>
          <p class="mt-1 text-sm text-theme-muted">Mix any of these; I'll put everything at a sensible time.</p>
          <ul class="mt-4 space-y-2.5">
            <li>
              <NuxtLink :to="ideasLink" class="way">
                <span class="way-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="3" width="12" height="16" rx="3" transform="rotate(-8 10 11)" /><rect x="8" y="5" width="12" height="16" rx="3" /></svg></span>
                <span><span class="block font-bold">Keep or skip ideas</span><span class="block text-sm text-theme-muted">Ideas for {{ midSentence(ownTitle(own)) }}, one card at a time</span></span>
              </NuxtLink>
            </li>
            <li class="way is-stack">
              <span class="flex items-center gap-3.5">
                <span class="way-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
                <span><span class="block font-bold">Add by kind</span><span class="block text-sm text-theme-muted">Who runs it, how long and the price</span></span>
              </span>
              <span class="mt-3 flex flex-wrap gap-2" role="group" aria-label="Add by kind">
                <button v-for="g in addKinds" :key="g.key" type="button" class="chip" @click="openKind(g.key)">{{ g.label }}</button>
              </span>
            </li>
            <li>
              <button type="button" class="way w-full text-left" @click="focusTalk">
                <span class="way-icon" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10a7 7 0 0 0 14 0M12 17v5" /></svg></span>
                <span><span class="block font-bold">Tell me</span><span class="block text-sm text-theme-muted">"A boat cruise, then a long lunch"</span></span>
              </button>
            </li>
          </ul>
          <template v-if="readyPlans.length">
            <h2 class="mt-7 text-base font-bold">Or start from one of my plans</h2>
            <ul class="mt-2 flex flex-wrap gap-2">
              <li v-for="p in readyPlans" :key="p.slug"><NuxtLink :to="planPath(p.slug)" class="chip">{{ p.name }}</NuxtLink></li>
            </ul>
          </template>
        </div>
        <div v-if="nightOffer" class="night-offer ml-[5.25rem]" role="region" aria-labelledby="night-h">
          <div class="flex items-center gap-2">
            <svg width="24" height="24" viewBox="0 0 28 28" aria-hidden="true"><path d="M19 4a10 10 0 1 0 5 17A9 9 0 0 1 19 4z" fill="var(--ds-sun)" /></svg>
            <h2 id="night-h" class="text-lg font-bold">{{ lateHome ? 'Or stay the night?' : 'Make it a night?' }}</h2>
          </div>
          <p class="mt-1 text-sm text-white">{{ lateHome ? 'Sleep nearby instead of driving home in the dark, and go back after breakfast.' : 'Stay over and go back after breakfast.' }}</p>
          <div v-for="p in nightOffer.picks" :key="p.slug" class="mt-3 flex items-center gap-3 rounded-ds-l bg-white p-2.5 text-ds-ink">
            <div class="thumb"><ProductPhoto :photo="p.photo" sizes="3.5rem" decorative /></div>
            <div class="min-w-0 text-sm">
              <p class="font-bold">{{ p.name }}<span v-if="nightOffer.picks.length > 1" class="font-normal">, for {{ p.guests }}</span></p>
              <p class="text-theme-muted">{{ p.partnerName }}<template v-if="p.amountPesewas != null">, {{ formatCedis(p.amountPesewas) }}</template></p>
            </div>
          </div>
          <p class="mt-2 text-sm text-white/90">I'd pick {{ nightOffer.picks.length > 1 ? 'these' : 'this' }}: {{ why(nightOffer) }}{{ nightOffer.agreed ? ' (with your company\'s prices)' : '' }}.<template v-if="roomierLine(nightOffer)"> {{ roomierLine(nightOffer) }}</template></p>
          <div class="mt-3 grid grid-cols-2 gap-2">
            <button type="button" class="night-btn" @click="nightDeclined = true">Keep it a day</button>
            <button type="button" class="night-btn is-main" @click="stayTheNight">Stay the night</button>
          </div>
        </div>
        <p class="ml-[5.25rem] mt-3 text-[0.8125rem] text-theme-muted">Times are my suggestion; each partner confirms theirs.</p>
        <!-- Take the plan with you (#96): send it to someone, or put it in the calendar -->
        <div v-if="stops.length" class="ml-[5.25rem] mt-4 flex flex-wrap gap-2">
          <ShareButton label="Share this plan" :title="`${t.name}, ${niceDate}`" :text="shareText" :url="shareUrl" @shared="onShared" />
          <button v-if="!groupCode" type="button" class="cal-btn" @click="groupStart = true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20a6 6 0 0 1 12 0M14.5 20a4.5 4.5 0 0 1 6.5-4" /></svg>
            <span>Plan it together</span>
          </button>
          <button type="button" class="cal-btn" @click="addToCalendar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
            <span>Add to my calendar</span>
          </button>
        </div>
        <div v-if="stops.length" class="next ml-[5.25rem]">
          <p class="font-bold">What happens when you book</p>
          <p>You pay by mobile money or card, and each partner confirms their part. I send the plan and every contact on WhatsApp.</p>
          <!-- What's paid when (#32, D57): from the quote engine and the occasion's policy -->
          <p v-if="quote?.depositPesewas != null">
            <template v-if="quote.balancePesewas && quote.balanceDueDate">{{ formatCedis(quote.depositPesewas) }} when you book, and the other {{ formatCedis(quote.balancePesewas) }} by {{ formatDate(new Date(`${quote.balanceDueDate}T00:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) }}.</template>
            <template v-else>{{ formatCedis(quote.depositPesewas) }}, all when you book.</template>
          </p>
          <!-- Cancelling (D62, #273): the occasion's terms, and any stop's own -->
          <p v-if="quote?.policy && (quote.policy.cancellation || quote.policy.refundTiers?.length)">{{ quote.policy.cancellation ?? termsLine(quote.policy.refundTiers) }}</p>
          <p v-for="o in quote?.ownTerms ?? []" :key="o.product">{{ o.label }} has its own terms: {{ termsLine(o.refundTiers) }}</p>
          <p class="text-theme-muted">Nothing to pay yet. The price you see has no booking fee on top.</p>
        </div>
      </section>
      <!-- The app, offered to someone who came back (#980); a quiet occasion only once it's booked -->
      <LazyKeepOnPhone v-if="ready && cameBack && !groupCode && planMood !== 'still'" kind="plan" :rules="plannerRules.keep" :pocket="pocketed" :not-iphone="!!companyToken()" class="mt-4" />
      </template>
    </template>

    <!-- One stop, or free time: move, swap, remove, add -->
    <dialog ref="sheet" class="sheet" aria-labelledby="sheet-h" @click.self="closeSheet" @close="picked = null">
      <div v-if="pickedStop" class="sheet-body">
        <PhotoGallery v-if="photosFor(pickedStop.product).length" :photos="photosFor(pickedStop.product)" :label="pickedStop.label" variant="sheet" class="mb-3.5" />
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-sm text-theme-muted">{{ kindOf(pickedStop) ? KIND_WORD[kindOf(pickedStop)!] : 'Stop' }}, {{ pickedStop.start }}</p>
            <h2 id="sheet-h" class="font-heading text-xl font-extrabold">{{ pickedStop.label }}</h2>
          </div>
          <button type="button" class="done" @click="closeSheet">Done</button>
        </div>
        <p v-if="tip" class="mt-2 text-sm" :class="pickedStop.clash || unavailable(pickedStop.product) ? 'font-semibold text-ds-danger' : ''">{{ tip }}</p>
        <div v-if="optionFor(pickedStop.product)?.included?.length || optionFor(pickedStop.product)?.excluded?.length" class="covers">
          <p v-if="optionFor(pickedStop.product)?.included?.length"><span class="font-bold">Included:</span> {{ optionFor(pickedStop.product)!.included!.join(', ') }}</p>
          <p v-if="optionFor(pickedStop.product)?.excluded?.length" class="text-theme-muted"><span class="font-bold">Not included:</span> {{ optionFor(pickedStop.product)!.excluded!.join(', ') }}</p>
        </div>
        <!-- Where to meet, with directions (#96) -->
        <p v-if="optionFor(pickedStop.product)?.meetingPoint" class="mt-2 text-sm">
          <span class="font-bold">Meeting point:</span> {{ optionFor(pickedStop.product)!.meetingPoint }}.
          <a :href="directions(optionFor(pickedStop.product)!.meetingPoint!, optionFor(pickedStop.product)!.meetAt)" target="_blank" rel="noopener" class="font-semibold text-theme-accent underline">Directions<span class="sr-only"> (opens maps)</span></a>
        </p>
        <!-- Which day of the trip (#201): any stop but the transfer and the stay -->
        <div v-if="hasStay && !fixed(kindOf(pickedStop))" class="mt-4">
          <p class="text-sm font-bold">Which day</p>
          <div class="time-row" role="group" aria-label="Which day">
            <button v-for="d in nights + 1" :key="d" type="button" class="time-chip" :aria-pressed="pickedStop.day === d - 1" @click="setDay(pickedStop.product, d - 1)">
              <span>{{ dateAfter(d - 1) }}</span>
              <span v-if="d - 1 === nights" class="time-tag">you leave</span>
            </button>
          </div>
        </div>
        <!-- Where you sleep (#207): other places that sleep everyone, best fit first -->
        <div v-if="kindOf(pickedStop) === 'stay_night'" class="mt-4">
          <p v-if="currentStay" class="text-sm">{{ stayStops.every(s => s.auto) ? 'I picked it' : 'Why it fits' }}: {{ why(currentStay) }}.</p>
          <p v-if="roomierLine(currentStay)" class="mt-1 text-sm">{{ roomierLine(currentStay) }}</p>
          <LazyStayNear :stops="doing" :options="suggestions" :current="currentStay?.key ?? null" :mine="stayStops.every(s => s.auto)" :nights="nights" :road="plannerRules.road" @pick="pickStay" />
        </div>
        <div v-if="unavailable(pickedStop.product)" class="mt-4 flex flex-wrap gap-2">
          <button type="button" class="chip is-main" @click="closeSheet(); openPicker()">{{ hasStay ? 'Change the dates' : 'Change the day' }}</button>
        </div>
        <div v-else-if="!fixed(kindOf(pickedStop)) && pickedStop.kind !== 'add_on'" class="mt-4 flex flex-wrap gap-2">
          <div class="w-full">
            <p class="text-sm font-bold">Start at</p>
            <p v-if="scheduledTimes" class="text-[0.8125rem] text-theme-muted">The times {{ infoFor(pickedStop.product).partnerName ?? 'the partner' }} runs</p>
            <div class="time-row" role="group" aria-label="Start times">
              <button v-for="o in timeOptions" :key="o.at" type="button" class="time-chip" :class="{ 'is-warn': !o.current && !o.full && (o.clash || o.late) }" :aria-pressed="o.current" :aria-label="timeLabel(o)" :disabled="!!o.full && !o.current" @click="setTime(pickedStop.product, o.at)">
                <span class="tabular-nums">{{ o.at }}</span>
                <span v-if="o.full" class="time-tag">{{ o.full }}</span>
                <span v-else-if="o.suggested && !o.current" class="time-tag">my pick</span>
                <span v-else-if="!o.current && (o.clash || o.late)" class="time-dot" aria-hidden="true" />
              </button>
            </div>
            <p v-if="timeOptions.some(o => !o.current && !o.full && (o.clash || o.late))" class="mt-1 text-[0.8125rem] text-theme-muted"><span class="time-dot is-inline" aria-hidden="true" /> doesn't fit as well; I'll say why if you pick it.</p>
          </div>
        </div>
        <template v-if="swaps.length">
          <h3 class="mt-5 text-sm font-bold">Or swap for</h3>
          <ul class="mt-2 space-y-2">
            <li v-for="o in swaps" :key="o.slug" class="option">
              <div v-if="o.photo" class="thumb"><ProductPhoto :photo="o.photo" sizes="3.5rem" decorative /></div>
              <div class="min-w-0 flex-1">
                <p class="font-semibold">{{ o.name }}</p>
                <p class="text-[0.8125rem] text-theme-muted">{{ o.partnerName }}, {{ optionPrice(o) }}<template v-if="hours(o.durationMinutes)">, {{ hours(o.durationMinutes) }}</template></p>
              </div>
              <button type="button" class="chip" @click="swap(pickedStop.product, o)">Swap</button>
            </li>
          </ul>
        </template>
        <button type="button" class="mt-5 text-sm font-semibold text-ds-danger underline underline-offset-2" @click="remove(pickedStop.product)">Remove from my day</button>
      </div>
      <!-- Build your own (#111): published things of one kind -->
      <div v-else-if="pickedKind" class="sheet-body">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-sm text-theme-muted">Add to your day</p>
            <h2 id="sheet-h" class="font-heading text-xl font-extrabold">{{ pickedKind.label }}</h2>
          </div>
          <button type="button" class="done" @click="closeSheet">Done</button>
        </div>
        <ul v-if="ofKind.length" class="mt-4 space-y-2">
          <li v-for="o in ofKind" :key="o.slug" class="option">
            <div v-if="o.photo" class="thumb"><ProductPhoto :photo="o.photo" sizes="3.5rem" decorative /></div>
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ o.name }}</p>
              <p class="text-[0.8125rem] text-theme-muted">{{ o.partnerName }}, {{ optionPrice(o) }}<template v-if="hours(o.durationMinutes)">, {{ hours(o.durationMinutes) }}</template></p>
            </div>
            <button type="button" class="chip" @click="addOption(o)">Add</button>
          </li>
        </ul>
        <p v-else class="mt-3 text-sm">Nothing of this kind is open for booking yet. Tell me what you'd like in the talk box and I'll pass it to your host when you book.</p>
      </div>
      <div v-else-if="pickedGap" class="sheet-body">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-sm text-theme-muted">From {{ pickedGap.start }}</p>
            <h2 id="sheet-h" class="font-heading text-xl font-extrabold">{{ freeTime(pickedGap.minutes) }} free</h2>
          </div>
          <button type="button" class="done" @click="closeSheet">Done</button>
        </div>
        <ul v-if="fillers.length" class="mt-4 space-y-2">
          <li v-for="o in fillers" :key="o.slug" class="option">
            <div v-if="o.photo" class="thumb"><ProductPhoto :photo="o.photo" sizes="3.5rem" decorative /></div>
            <div class="min-w-0 flex-1">
              <p class="font-semibold">{{ o.name }}</p>
              <p class="text-[0.8125rem] text-theme-muted">{{ o.partnerName }}, {{ optionPrice(o) }}<template v-if="hours(o.durationMinutes)">, {{ hours(o.durationMinutes) }}</template></p>
            </div>
            <button type="button" class="chip" @click="fill(pickedGap, o)">Add</button>
          </li>
        </ul>
        <p v-else class="mt-3 text-sm">Nothing I can book fits {{ freeTime(pickedGap.minutes).toLowerCase() }} yet. Keep it for doing nothing, or tell me what you'd like and I'll pass it to your host when you book.</p>
        <form class="talk mt-4" @submit.prevent="addWish(pickedGap)">
          <label for="gap-wish" class="sr-only">What would you like at {{ pickedGap.start }}?</label>
          <input id="gap-wish" v-model="wish" type="text" maxlength="200" autocomplete="off" enterkeyhint="done" :placeholder="fillers.length ? 'Or tell me something else' : 'A massage, kayaking, a nap…'" class="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none placeholder:text-ds-ink-muted">
          <button type="submit" class="h-10 shrink-0 rounded-full bg-theme-accent px-4 text-sm font-bold text-theme-accent-ink" :disabled="!wish.trim()">Keep it</button>
        </form>
      </div>
    </dialog>

    <!-- Plan it together (#99): loaded on tap -->
    <LazyGroupJoinSheet v-if="groupStart" mode="start" :trip-name="ownName || t.name" :plan="groupPlanBody()" :wishes="wishes" @done="groupStarted" @close="groupStart = false" />
    <!-- Book (#311): loaded on tap -->
    <LazyBookSheet v-if="bookOpen && quote" :request="planRequest(true)" :times="bookTimes" :title="bookTitle" :when="bookWhen" :lines="bookLines" :quote="quote" :staff="staff && !config.bookingOpen" :group="groupCode" @close="bookClosed" />

    <!-- While dragging: the new time, and what it would do, by the finger (#187) -->
    <div v-if="drag && dragTo" class="drag-bubble" :style="bubbleStyle" aria-hidden="true">
      <p class="text-2xl font-extrabold tabular-nums">{{ dragTo }}</p>
      <p v-if="dragPreview?.clash" class="text-[0.8125rem] font-semibold text-ds-danger">{{ dragPreview.clash }}</p>
      <p v-else-if="dragPreview?.late" class="text-[0.8125rem] font-semibold text-ds-warning">{{ dragPreview.late }}</p>
      <p v-else-if="dragPreview" class="text-[0.8125rem] text-theme-muted">Fits. Let go to move it here.</p>
      <p v-else class="text-[0.8125rem] text-theme-muted">Drag up for earlier, down for later.</p>
    </div>

    <!-- The meter and the talk bar -->
    <div v-if="bookable" ref="dock" class="dock">
      <div class="mx-auto max-w-2xl px-4">
        <p v-if="concierge.busy.value && !chatting" class="mb-2 rounded-ds-l bg-ds-surface-muted px-3 py-2 text-sm" aria-live="polite">Thinking about "{{ conciergeAsked }}"…</p>
        <div v-else-if="reply && !chatting" class="mb-2 rounded-ds-l bg-ds-surface-muted px-3 py-2 text-sm" aria-live="polite">
          <p v-if="conciergeAsked && reply === conciergeReply" class="mb-1 text-[0.8125rem] text-theme-muted">You asked: {{ conciergeAsked }}</p>
          <p class="flex items-center justify-between gap-3">
            <span class="whitespace-pre-line">{{ reply }}</span>
            <button v-if="history.length" type="button" class="shrink-0 font-semibold underline underline-offset-2" @click="undo">Undo</button>
          </p>
          <p v-if="conciergeExtra && reply === conciergeReply" class="mt-2 flex flex-wrap gap-2">
            <a v-if="conciergeExtra.link" :href="conciergeExtra.link.url" class="concierge-chip">{{ conciergeExtra.link.label }}</a>
            <a v-if="conciergeExtra.person && personHref" :href="personHref" target="_blank" rel="noopener" class="concierge-chip">Ask a person on WhatsApp</a>
          </p>
        </div>
        <div v-if="noticeOnScreen" class="mb-2 rounded-ds-l border border-ds-line px-3 py-2 text-[0.8125rem]">
          <p>{{ conciergeNotice }}</p>
          <p class="mt-1.5 flex items-center gap-3">
            <button type="button" class="concierge-chip" @click="concierge.seen()">Got it</button>
            <NuxtLink to="/privacy#concierge" class="font-semibold underline underline-offset-2">Privacy notice</NuxtLink>
          </p>
        </div>
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="text-xl font-extrabold tracking-[-0.02em]">
              <template v-if="quote?.totalPesewas != null">{{ formatCedis(quote.totalPesewas) }} <span class="text-sm font-semibold text-theme-muted">for {{ guests }}, {{ formatCedis(quote.perPersonPesewas) }} each</span></template>
              <template v-else-if="quote">{{ formatCedis(quote.pricedTotalPesewas) || 'GH₵0' }} <span class="text-sm font-semibold text-theme-muted">so far for {{ guests }}</span></template>
              <template v-else-if="!stops.length">GH₵0 <span class="text-sm font-semibold text-theme-muted">nothing planned yet</span></template>
              <template v-else-if="quoteError && !pricing">{{ offline ? 'Priced when you\'re back online' : 'Not priced yet' }}</template>
              <template v-else>Pricing your day…</template>
            </p>
            <div class="meter" role="progressbar" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100" :aria-label="`${priced} of ${quote?.lines.length ?? 0} stops priced`"><span :style="{ width: `${progress}%` }" /></div>
            <p v-if="pickupMissing && quote" class="mt-1 text-[0.8125rem] font-semibold">Add each flight's number and time to book.</p>
            <p v-if="quote" class="mt-1 text-[0.8125rem] text-theme-muted">{{ priced }} of {{ quote.lines.length }} stops priced<template v-if="included">, including {{ included.pesewas != null ? `${formatCedis(included.pesewas)} in taxes and levies` : 'taxes and levies' }}</template><template v-if="toConfirm">, {{ toConfirm }} to confirm with partners</template><template v-if="about(quote.totalPesewas ?? quote.pricedTotalPesewas)">. That's {{ about(quote.totalPesewas ?? quote.pricedTotalPesewas) }}; you pay in cedis</template></p>
          </div>
          <button v-if="canBook" type="button" class="shrink-0 rounded-ds-m bg-theme-accent px-5 py-3 text-base font-extrabold text-theme-accent-ink" @click="openBook">{{ quote?.totalPesewas != null && !quote.hostPrices ? 'Book' : 'Ask to book' }}</button>
          <NuxtLink v-else-if="!config.bookingOpen && !staff" :to="`${occasionPath(t.slug)}#signup-h`" class="shrink-0 rounded-ds-m bg-theme-accent px-3.5 py-2.5 text-center text-sm font-bold text-theme-accent-ink">Tell me when<br>booking opens</NuxtLink>
        </div>
        <form class="talk mt-3" @submit.prevent="said.trim() && talk(said)">
          <label for="plan-talk" class="sr-only">Change the plan in your own words</label>
          <input id="plan-talk" ref="talkInput" v-model="said" type="text" autocomplete="off" enterkeyhint="go" :placeholder="speech.listening.value ? (speech.heard.value || 'Listening…') : chatting ? 'Or say it in your own words' : concierge.available.value ? 'Ask me anything about your day' : own && !stops.length ? 'A boat cruise, then lunch' : stayStops.length && doing.length ? `Somewhere closer to ${doing[0]!.noun}` : 'Move lunch to 3pm'" class="min-w-0 flex-1 bg-transparent py-2.5 text-base outline-none placeholder:text-ds-ink-muted" @focus="concierge.wake()">
          <TalkButton :has-text="!!said.trim()" :listening="speech.listening.value" :supported="speech.supported.value" :send-label="concierge.available.value ? 'Ask or change the plan' : 'Change the plan'" @listen="concierge.wake(); speech.toggle()" />
        </form>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* The concierge's buttons under its reply, and the mark on what it added (#61) */
.concierge-chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 0.875rem; border-radius: 999px; border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); color: var(--ds-ink); font-weight: 700; text-decoration: none; }
.concierge-chip:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.concierge-new { margin-left: 0.5rem; padding: 0.0625rem 0.375rem; border-radius: 999px; background: var(--ds-ink); color: var(--ds-surface-raised); font-size: 0.6875rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; vertical-align: 0.125rem; }
/* The pass itself, its notches and perforation: DsTicket (#1072) */
.pass { --tk-fill: var(--theme-accent); --tk-perf: rgb(255 255 255 / 0.45); --tk-stub: 8.5rem; --tk-radius: var(--ds-radius-xl); --tk-notch: 9px; color: var(--theme-accent-ink); }
.pass-main { padding: 1rem 1rem 1.125rem 1.125rem; }
.pass-stub { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.875rem 0.75rem; }
/* An outline, not a light tint: text keeps the accent ink on the accent itself, which themeSkin keeps at AA (a 16% white tint took one theme to 4.1:1, #239) */
.stub-field { position: relative; display: flex; flex-direction: column; border-radius: 12px; padding: 0.375rem 0.625rem; border: 1.5px solid color-mix(in srgb, var(--theme-accent-ink) 45%, transparent); }
.stub-label { font-size: 0.8125rem; opacity: 0.95; }
.stub-value { font-size: 0.9375rem; font-weight: 800; }
.stub-date { position: absolute; inset: 0; opacity: 0; cursor: pointer; background: transparent; color: transparent; border: 0; }
.stub-field:focus-within { outline: 2px solid currentColor; outline-offset: 2px; }
.stub-step { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 50%; background: rgb(255 255 255 / 0.22); }
.stub-step:disabled { opacity: 0.4; }

.sky-wrap { --sky-x: 3.25rem; --sky-w: 22px; position: relative; padding: 0.5rem 0; }
.sky { position: absolute; left: var(--sky-x); top: 0; bottom: 2.75rem; width: var(--sky-w); border-radius: 11px; background: linear-gradient(180deg, #fde2c4 0%, #fff1c9 12%, #cfe9f7 30%, #9fd3ee 55%, #fbd59a 82%, #f0a37a 100%); }
.row { position: relative; display: flex; align-items: flex-start; gap: 0.75rem; min-height: 3.5rem; padding-bottom: 0.75rem; }
.hour { width: 2.75rem; flex: none; padding-top: 0.75rem; text-align: right; font-size: 0.8125rem; font-weight: 700; color: var(--theme-muted); font-variant-numeric: tabular-nums; }
/* Centred on the sky bar whatever its size (#224) */
.node { position: absolute; left: calc(var(--sky-x) + var(--sky-w) / 2); top: 1rem; transform: translateX(-50%); box-sizing: border-box; width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 3px solid var(--theme-accent); }
.node.is-end { border-color: #f0a37a; }
.node.is-clash { border-color: var(--ds-danger); }
.card { position: relative; margin-left: 1.75rem; flex: 1; min-width: 0; padding: 0.75rem 0.875rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); background: var(--theme-bg); box-shadow: 0 2px 8px rgb(34 34 34 / 0.05); transition: box-shadow 150ms ease-out; }
.card.is-addon { padding: 0.5rem 0.875rem; }
.card.is-clash { border-color: var(--ds-danger); }
.card.is-dragging { z-index: 5; box-shadow: 0 12px 28px rgb(34 34 34 / 0.18); border-color: var(--theme-accent); }
.card-tap { position: absolute; inset: 0; border-radius: inherit; }
.card-tap:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }
.grip { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; width: 2.25rem; height: 2.75rem; margin: -0.5rem -0.5rem 0 0; flex: none; cursor: grab; touch-action: none; border-radius: 10px; }
.grip:active { cursor: grabbing; background: var(--ds-surface-muted); }
.grip { color: var(--theme-muted); }
.hour-btn { display: inline-flex; align-items: center; justify-content: flex-end; gap: 2px; margin-top: 0.4rem; padding: 0.25rem 0.125rem 0.25rem 0; border-radius: 8px; color: var(--theme-ink); text-decoration: underline dotted; text-underline-offset: 3px; }
.hour-btn:hover { background: var(--ds-surface-muted); }
.hour-btn:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 1px; }
/* Where the stop was, while it's being dragged */
.row.is-lifted::after { content: ""; position: absolute; left: 5.25rem; right: 0; top: 0; bottom: 0.75rem; border: 2px dashed var(--theme-accent); border-radius: var(--ds-radius-l); opacity: 0.45; pointer-events: none; }
.drag-bubble { position: fixed; z-index: 40; width: 13.5rem; padding: 0.5rem 0.75rem; border-radius: 14px; background: var(--theme-bg); box-shadow: 0 10px 28px rgb(34 34 34 / 0.22); border: 1px solid var(--theme-border); pointer-events: none; }
.hint { position: absolute; z-index: 6; right: -0.25rem; top: calc(100% + 8px); width: 15rem; display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 0.5rem; align-items: start; padding: 0.75rem; border-radius: 14px; background: var(--ds-ink); color: #fff; box-shadow: 0 10px 24px rgb(34 34 34 / 0.25); }
.hint::before { content: ""; position: absolute; top: -6px; right: 1rem; width: 12px; height: 12px; background: var(--ds-ink); transform: rotate(45deg); }
.hint-hand { grid-row: span 2; animation: press-drag 2.4s ease-in-out infinite; }
.hint-ok { grid-column: 2; justify-self: start; margin-top: 0.25rem; padding: 0.25rem 0.75rem; border-radius: 999px; background: #fff; color: var(--ds-ink); font-size: 0.8125rem; font-weight: 700; }
@keyframes press-drag { 0%, 20% { transform: translateY(0) scale(1); } 30% { transform: translateY(0) scale(0.88); } 70% { transform: translateY(12px) scale(0.88); } 85%, 100% { transform: translateY(12px) scale(1); opacity: 0; } }
.time-row { display: flex; gap: 0.5rem; margin: 0.5rem -1.25rem 0; padding: 0 1.25rem 0.25rem; overflow-x: auto; scroll-padding: 0 1.25rem; scrollbar-width: none; }
.time-row::-webkit-scrollbar { display: none; }
.time-chip { position: relative; flex: none; display: inline-flex; flex-direction: column; align-items: center; min-width: 4rem; padding: 0.5rem 0.625rem; border: 1px solid var(--ds-line); border-radius: 12px; background: var(--ds-surface-raised); font-weight: 700; line-height: 1.1; }
.time-chip[aria-pressed="true"] { border-color: transparent; background: var(--theme-accent); color: var(--theme-accent-ink); }
.time-chip.is-warn { color: var(--theme-muted); }
.time-chip:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
.time-chip:disabled .time-tag { color: inherit; }
.time-chip:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }
.time-tag { margin-top: 2px; font-size: 0.8125rem; font-weight: 600; color: var(--ds-lagoon-deep); }
.time-dot { position: absolute; top: 5px; right: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--ds-danger); }
.time-dot.is-inline { position: static; display: inline-block; vertical-align: middle; margin-right: 2px; }
.grip:hover, .grip:active { color: var(--theme-ink); }
.card.is-locked { border-color: var(--ds-danger); background: #fdf6f6; }
.card.is-locked .card-tap { z-index: 0; }
.thumb { width: 3.5rem; height: 3.5rem; flex: none; overflow: hidden; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); }
.cal-btn { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; padding: 0 0.875rem; border: 1px solid var(--theme-border); border-radius: 999px; background: var(--theme-bg); color: var(--theme-ink); font-size: 0.875rem; font-weight: 700; }
.group-bar { padding: 0.75rem 1rem; border: 2px solid var(--theme-accent); border-radius: var(--ds-radius-l); background: var(--theme-bg); }
.group-save { min-height: 44px; padding: 0 1rem; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 0.875rem; font-weight: 800; }
.group-save:disabled { opacity: 0.6; }
.cal-btn:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }
.night-offer { margin-top: 1rem; padding: 1rem; border-radius: var(--ds-radius-xl); background: var(--ds-lagoon-deep); color: #fff; }
.night-btn { min-height: 44px; border: 1px solid rgb(255 255 255 / 0.5); border-radius: 999px; font-size: 0.9375rem; font-weight: 700; color: #fff; }
.night-btn.is-main { border-color: transparent; background: #fff; color: var(--ds-ink); }
.covers { margin-top: 0.75rem; display: grid; gap: 0.25rem; padding: 0.625rem 0.75rem; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); font-size: 0.875rem; }
.next { margin-top: 1rem; display: grid; gap: 0.25rem; padding-top: 0.875rem; border-top: 1px solid var(--theme-border); font-size: 0.875rem; }
.locked { position: relative; z-index: 1; margin-top: 0.5rem; font-size: 0.875rem; }
.row.is-day { min-height: 0; padding: 0.5rem 0 0.75rem; }
.day-head { margin-left: 1.75rem; flex: 1; padding-top: 0.25rem; font-weight: 800; }
.node.is-night { background: #2b3a67; border-color: #2b3a67; }
.travel { margin: 0.25rem 0 0 1.75rem; flex: 1; padding: 0.375rem 0 0.375rem 0.875rem; border-left: 2px dashed var(--theme-border); font-size: 0.8125rem; color: var(--theme-muted); }
.gap { margin-left: 1.75rem; flex: 1; padding: 0.75rem 0.875rem; border: 2px dashed #e3cfa8; border-radius: var(--ds-radius-l); background: rgb(255 255 255 / 0.7); font-size: 0.875rem; text-align: left; }
.gap:hover { background: #fff; }
.pick-wrap { margin-left: 1.75rem; flex: 1; min-width: 0; }
.add-arrival { display: block; width: 100%; padding: 0.75rem 0.875rem; border: 2px dashed var(--theme-border); border-radius: var(--ds-radius-l); background: rgb(255 255 255 / 0.7); text-align: left; font-size: 0.875rem; }
.add-arrival:focus-visible { outline: 3px solid var(--theme-ink); outline-offset: 2px; }
.pick-offer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.75rem 1rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); font-size: 0.875rem; }
.end { margin: 0.625rem 0 0 1.75rem; font-weight: 700; font-size: 0.875rem; }
.pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.8125rem; font-weight: 700; }
.pill.ok { background: #e6f3ec; color: var(--ds-success); }
.pill.req { background: #fff4dc; color: var(--ds-warning); }
.pill.no { background: #fbebeb; color: var(--ds-danger); }
.pill.tbc { background: #f1f1f1; color: #555; }
.pill.mine { background: var(--ds-calm); color: var(--ds-lagoon-deep); }

.sheet { width: 100%; max-width: 40rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: var(--theme-bg); color: var(--theme-ink); }
.sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.sheet[open] { animation: rise 220ms ease-out; }
@keyframes rise { from { transform: translateY(24px); opacity: 0.6; } to { transform: none; opacity: 1; } }
.sheet-body { max-height: 80dvh; overflow-y: auto; padding: 1.25rem 1.25rem calc(1.5rem + env(safe-area-inset-bottom)); }
.done { flex: none; padding: 0.375rem 0.875rem; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.875rem; font-weight: 700; }
.chip { flex: none; padding: 0.5rem 0.875rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.875rem; font-weight: 700; }
.chip.is-main { border-color: transparent; background: var(--theme-accent); color: var(--theme-accent-ink); }
/* Build your own (#111): the empty day's three ways in */
.own-empty { margin-top: 0.5rem; padding: 1.125rem 1rem; border: 2px dashed var(--theme-border); border-radius: var(--ds-radius-xl); background: var(--theme-bg); }
.way { display: flex; align-items: center; gap: 0.875rem; padding: 0.875rem; border: 1px solid var(--ds-line); border-radius: var(--ds-radius-l); background: var(--ds-surface-raised); color: var(--theme-ink); }
.way.is-stack { flex-direction: column; align-items: flex-start; }
/* --pass-up: how far it gives way to the chat on a short screen (#826) */
.chat-top { --under: 3.5rem; position: sticky; top: calc(var(--under) - var(--pass-up, 0px)); z-index: 5; padding-bottom: 0.5rem; background: var(--theme-bg); transition: top 250ms ease-out; }
@media (min-width: 768px) { .chat-top { --under: 4.5rem; } }
/* At some phones' pixel densities the browser repeats this block's top edge, the ticket's colour, as a hairline under it: an edge of the page's own colour */
.chat-top { outline: 2px solid var(--theme-bg); }
/* An outline, never the ticket's own colour: two filled boxes against each other hid the ticket's corners and notch */
.pass-tail { margin-top: 0.625rem; padding: 0.25rem 1.125rem; border: 1.5px solid var(--theme-accent); border-radius: var(--ds-radius-xl); color: var(--theme-ink); }
.slot { display: flex; align-items: center; gap: 0.5rem; min-height: 2.125rem; font-size: 0.8125rem; }
.slot + .slot { border-top: 1px solid var(--theme-border); }
.slot.is-empty, .slot.is-more { color: var(--theme-muted); }
.way-icon { display: grid; flex: none; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: var(--ds-radius-m); background: var(--theme-tint, var(--ds-surface-tint)); color: var(--theme-accent); }
.option { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 0.875rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); }

.dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 20; padding: 0.875rem 0 1rem; border-radius: 24px 24px 0 0; background: var(--theme-bg); box-shadow: 0 -4px 16px rgb(34 34 34 / 0.08); }
.meter { margin-top: 0.375rem; height: 6px; width: 12rem; max-width: 100%; overflow: hidden; border-radius: 3px; background: #eee; }
.meter span { display: block; height: 100%; background: var(--theme-accent); transition: width 500ms ease-out; }
.talk { --talk-send: var(--theme-accent); --talk-send-ink: var(--theme-accent-ink); display: flex; align-items: center; gap: 0.5rem; padding: 0.25rem 0.25rem 0.25rem 1rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised); }
/* The focus ring goes round the whole pill, as in Tell me (#213) */
.talk input:focus, .talk input:focus-visible { outline: none; box-shadow: none; }
.talk:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 2px var(--ds-ink); }
@media (prefers-reduced-motion: reduce) {
  .meter span, .card, .chat-top { transition: none; }
  .sheet[open], .hint-hand { animation: none; }
}
.matters { display: flex; flex-wrap: wrap; gap: 0.5rem 1.25rem; }
.matters-label { margin-right: 0.25rem; font-size: 0.8125rem; font-weight: 700; color: var(--theme-muted); }
.matter { min-height: 2.25rem; padding: 0 0.875rem; border: 1px solid var(--ds-line); border-radius: 999px; background: var(--ds-surface-raised); font-size: 0.875rem; font-weight: 700; }
.matter[aria-pressed="true"] { border-color: transparent; background: var(--theme-accent); color: var(--theme-accent-ink); }
.matter:focus-visible, .stay-alt:focus-visible { outline: 2px solid var(--theme-accent); outline-offset: 2px; }
.stay-alt { display: block; width: 100%; padding: 0.75rem 0.875rem; border: 1px solid var(--theme-border); border-radius: var(--ds-radius-l); text-align: left; }
</style>
