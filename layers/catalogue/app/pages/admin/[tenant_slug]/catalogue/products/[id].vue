<script setup lang="ts">
import { stepKept, PERCENT_RULES, percentBounds, percentLimits, startScale, type PercentRules } from '~~/layers/catalogue/shared/utils/percentRules'

/**
 * Edit one product (#28): details, the partner's rate and our markup (the
 * guest price is shown live and saved by the server), what's included,
 * logistics, the publishing checks and the schedule. Publishing is refused
 * with reasons until every check passes (D2, D7).
 */
const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const id = computed(() => route.params.id as string)
const toast = useToast()

interface Rule { id: string, daysOfWeek: number[], startTimes: string[], capacityPerSlot: number, validFrom: string, validTo: string | null, minNights: number | null }
interface Exception { id: string, onDate: string, closed: boolean, capacity: number | null, note: string | null, closedByOrganizationId: string | null }
interface Detail {
  canEdit: boolean
  product: Record<string, any>
  supplier: { name: string, slug: string, partnerType: string | null }
  partnership: { id: string, rateBasis: string, commissionPercent: number | null, status: string } | null
  rateBasis: string
  margin: number | null
  blockers: string[]
  /** The partner's checks this host keeps, per kind (#136) */
  checks: Array<{ kind: string, label: string, expiresOn: string | null, status: 'valid' | 'expiring' | 'expired' | 'missing' }>
  /** The supplier's cars of this vehicle and size that can go today (#1118) */
  fleetCars: number
  rules: Rule[]
  exceptions: Exception[]
  /** Bookable occasions whose default bundle names this product (#428, D135) */
  bookableThemes: Array<{ slug: string, name: string }>
  /** Stays (#208): occasions to pick from and the together keys this host's other stays use */
  occasions: Array<{ slug: string, name: string, status: string }>
  togetherKeys: Array<{ key: string, stays: string[] }>
  /** What its price was, who changed it and why (#710) */
  priceHistory: Array<{ id: string, at: string, by: string, reason: string, changes: PriceChange[] }>
  /** The companies' rate cards that price it, today or later (#920) */
  agreedPrices: Array<{ cardId: string, company: string, unitPricePesewas: number }>
  /** Paystack's fee as a fraction (System → Payments, #659) */
  feeRate?: number
  /** How far a markup and what a partner keeps can go (System → Bookings, #1084) */
  percents: PercentRules
}

const { data, refresh, error } = await useFetch<Detail>(() => `/api/host/${slug.value}/products/${id.value}`)
const percents = computed(() => data.value?.percents ?? PERCENT_RULES.defaults)
useHead({ title: computed(() => data.value ? `${data.value.product.name} · Catalogue` : 'Product') })

// Form state in cedis for money; converted to pesewas on save
const f = reactive({
  name: '', description: '', kind: 'experience', priceBasis: 'per_person', bookingMode: 'on_request',
  netRate: null as number | null, publicPrice: null as number | null, markupPercent: 15, rateIsEstimate: true,
  included: '', excluded: '', meetingPoint: '', durationMinutes: null as number | null, place: '', outdoors: false, deliversPhotos: false, weatherRainMm: null as number | null, weatherWindKmh: null as number | null,
  weekendRate: null as number | null, peakRate: null as number | null, weekendNights: [...DEFAULT_WEEKEND_NIGHTS] as number[], peakDates: [] as PeakDates[], peakMinNights: null as number | null,
  // The stay this one is part of (#274); 'none' because a select item can't be empty (Reka UI)
  partOf: 'none',
  minGuests: 1, maxGuests: null as number | null, minNights: 1, noticeHours: 24, dailyInstantAllotment: 0,
  vehicle: 'car' as VehicleKind, ride: '', fromFleet: false, tripPriced: false, airportPickup: false, bagsPerCar: null as number | null, childSeats: null as number | null, pickupWaitMinutes: null as number | null, airportDropoff: false, dropoffLeadMinutes: null as number | null,
  needsLicence: false, rateInWriting: false, termsOnFile: false,
  requiredChecks: [] as string[]
})
function load() {
  const p = data.value?.product
  if (!p) return
  Object.assign(f, {
    name: p.name, description: p.description ?? '', kind: p.kind, priceBasis: p.priceBasis, bookingMode: p.bookingMode,
    netRate: p.netRatePesewas == null ? null : p.netRatePesewas / 100,
    publicPrice: p.publicPricePesewas == null ? null : p.publicPricePesewas / 100,
    markupPercent: p.markupPercent, rateIsEstimate: p.rateIsEstimate,
    weekendRate: p.weekendRatePesewas == null ? null : p.weekendRatePesewas / 100, peakRate: p.peakRatePesewas == null ? null : p.peakRatePesewas / 100,
    weekendNights: [...(p.weekendNights ?? DEFAULT_WEEKEND_NIGHTS)], peakDates: (p.peakDates ?? []).map((d: PeakDates) => ({ ...d })), peakMinNights: p.peakMinNights ?? null,
    partOf: p.partOfProductId ?? 'none',
    included: (p.included ?? []).join('\n'), excluded: (p.excluded ?? []).join('\n'),
    meetingPoint: p.meetingPoint ?? '', durationMinutes: p.durationMinutes, place: p.lat != null && p.lng != null ? `${p.lat}, ${p.lng}` : '', outdoors: !!p.outdoors, deliversPhotos: !!p.deliversPhotos, weatherRainMm: p.weatherRainMm ?? null, weatherWindKmh: p.weatherWindKmh ?? null, minGuests: p.minGuests, maxGuests: p.maxGuests, minNights: p.minNights ?? 1,
    noticeHours: p.noticeHours, dailyInstantAllotment: p.dailyInstantAllotment,
    vehicle: VEHICLE_KINDS.find(k => k === p.vehicle) ?? 'car', ride: p.ride ?? '', fromFleet: !!p.fromFleet, tripPriced: !!p.tripPriced, airportPickup: !!p.airportPickup, bagsPerCar: p.bagsPerCar ?? null, childSeats: p.childSeats ?? null, pickupWaitMinutes: p.pickupWaitMinutes ?? null, airportDropoff: !!p.airportDropoff, dropoffLeadMinutes: p.dropoffLeadMinutes ?? null,
    needsLicence: p.needsLicence, rateInWriting: p.rateInWriting, termsOnFile: p.termsOnFile,
    requiredChecks: [...(p.requiredChecks ?? [])]
  })
}
watch(data, load, { immediate: true })

// Photos by link (#193): the first is the cover. Kept with the rest of the form on Save.
const photos = ref<Array<{ src: string, alt: string, credit?: string }>>([])
watch(data, () => { photos.value = [...(data.value?.product.photos ?? [])] }, { immediate: true })
const newPhoto = reactive({ src: '', alt: '', credit: '' })
const photoError = ref('')
function addPhoto() {
  const checked = cleanPhotos([...photos.value, { ...newPhoto }], photos.value.map(p => p.src))
  if ('error' in checked) { photoError.value = checked.error; return }
  photos.value = checked.photos
  Object.assign(newPhoto, { src: '', alt: '', credit: '' })
  photoError.value = ''
}
function makeCover(i: number) {
  const [p] = photos.value.splice(i, 1)
  if (p) photos.value.unshift(p)
}
const removePhoto = (i: number) => { photos.value.splice(i, 1) }
// Sent only when changed: untouched photos stay as they are (null lets the stock seed fill them, D42)
const photosChanged = computed(() => {
  const saved = (data.value?.product.photos ?? []) as Array<{ src: string, alt: string, credit?: string }>
  return photos.value.length !== saved.length || photos.value.some((p, i) => p.src !== saved[i]?.src || p.alt !== saved[i]?.alt || p.credit !== saved[i]?.credit)
})

// Places to look around before booking (#137, D308): kept with the form on Save, sent only when changed, as photos are
const scenes = ref<Scene[]>([])
watch(data, () => { scenes.value = (data.value?.product.scenes ?? []).map(s => ({ ...s })) }, { immediate: true })
const newScene = reactive({ name: '', src: '', alt: '', credit: '', spread: 360 })
const sceneError = ref('')
function addScene() {
  const checked = cleanScenes([...scenes.value, { ...newScene }])
  if ('error' in checked) { sceneError.value = checked.error; return }
  scenes.value = checked.scenes
  Object.assign(newScene, { name: '', src: '', alt: '', credit: '', spread: 360 })
  sceneError.value = ''
}
const scenesChanged = computed(() => JSON.stringify(scenes.value.map(s => [s.name, s.src, s.alt, s.credit ?? '', s.spread])) !== JSON.stringify((data.value?.product.scenes ?? []).map(s => [s.name, s.src, s.alt, s.credit ?? '', s.spread])))

const canEdit = computed(() => !!data.value?.canEdit)
const commission = computed(() => data.value?.rateBasis === 'commission')
/* Where it is (#135, #131): "lat, lng" as Google Maps copies it */
const placeParts = computed(() => {
  const t = f.place.trim()
  if (!t) return null
  const m = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/)
  if (!m) return 'bad'
  const lat = Number(m[1])
  const lng = Number(m[2])
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : 'bad'
})
const placeError = computed(() => placeParts.value === 'bad' ? 'Write it as latitude, longitude, like 6.2546, 0.0839' : null)
function placeBody() {
  const p = placeParts.value
  return {
    ...(p === 'bad' ? {} : { lat: p?.lat ?? null, lng: p?.lng ?? null }),
    outdoors: f.outdoors,
    deliversPhotos: f.deliversPhotos,
    weatherRainMm: f.outdoors ? (f.weatherRainMm || null) : null,
    weatherWindKmh: f.outdoors ? (f.weatherWindKmh || null) : null
  }
}
const toPesewas = (cedis: number | null) => (cedis == null || Number.isNaN(cedis) ? null : Math.round(cedis * 100))
const previewInput = computed(() => ({
  rateBasis: data.value?.rateBasis ?? 'net_rate',
  netRatePesewas: toPesewas(f.netRate),
  publicPricePesewas: toPesewas(f.publicPrice),
  markupPercent: f.markupPercent ?? 0,
  commissionPercent: data.value?.partnership?.commissionPercent ?? 0
}))
const previewPrice = computed(() => guestPricePesewas(previewInput.value, data.value?.feeRate))
/** Weekend and peak nights (#209): each rate through the same pricing engine, previewed as saving will work it out */
const rateAt = (cedis: number | null) => guestPricePesewas({ ...previewInput.value, netRatePesewas: toPesewas(cedis), publicPricePesewas: toPesewas(cedis) }, data.value?.feeRate)
const byNight = computed(() => f.priceBasis === 'night')
const weekendPrice = computed(() => rateAt(f.weekendRate))
const peakPrice = computed(() => rateAt(f.peakRate))
const ratesError = computed(() => {
  if (!byNight.value) return null
  const nights = cleanWeekendNights(f.weekendNights)
  if ('error' in nights) return nights.error
  const dates = cleanPeakDates(f.peakDates)
  if ('error' in dates) return dates.error
  return stayRatesProblem({ weekday: previewPrice.value, weekend: weekendPrice.value, peak: peakPrice.value, peakDates: dates.dates })
})
const ratesBody = () => byNight.value
  ? { weekendRatePesewas: toPesewas(f.weekendRate), peakRatePesewas: toPesewas(f.peakRate), weekendNights: f.weekendNights, peakDates: f.peakDates, peakMinNights: f.peakMinNights || null }
  : {}
// The space a stay shares (#274, D314)
const wholeItems = computed(() => [{ label: 'Nothing: it is a stay of its own', value: 'none' }, ...(data.value?.wholes ?? []).map(w => ({ label: w.name, value: w.id }))])
const newPeak = reactive({ name: '', from: '', to: '' })
const peakError = ref('')
function addPeak() {
  const checked = cleanPeakDates([...f.peakDates, { ...newPeak, to: newPeak.to || newPeak.from }])
  if ('error' in checked) { peakError.value = checked.error; return }
  f.peakDates = checked.dates
  Object.assign(newPeak, { name: '', from: '', to: '' })
  peakError.value = ''
}

/** What we keep, itemised: the price, the taxes in it, Paystack's fee, the partner, us (#549, D215) */
const previewParts = computed(() => marginParts(previewInput.value, data.value?.taxes ?? [], data.value?.feeRate))
/** Paystack's fee as System → Payments sets it (#659): "1.95%" */
const feeWords = computed(() => `${Math.round((data.value?.feeRate ?? 0.0195) * 10_000) / 100}%`)
const status = computed(() => data.value?.product.status as 'draft' | 'published' | 'unpublished')
const tested = computed(() => data.value?.product.testedOn as string | null)

// A new price needs a reason (#710, D326): the same rule the server refuses by, on what the form would save
const reason = ref('')
const reprice = ref(false)
watch(data, () => { reason.value = ''; reprice.value = false })
const priceNow = computed(() => data.value!.product as unknown as PriceFacts)
const priceNext = computed((): PriceSnapshot => {
  const night = byNight.value
  return {
    netRatePesewas: toPesewas(f.netRate), publicPricePesewas: toPesewas(f.publicPrice), markupPercent: f.markupPercent ?? 0, priceBasis: f.priceBasis,
    weekendRatePesewas: night ? toPesewas(f.weekendRate) : null, peakRatePesewas: night ? toPesewas(f.peakRate) : null, weekendNights: f.weekendNights, peakDates: f.peakDates, tripPriced: f.fromFleet && f.tripPriced,
    guestPricePesewas: previewPrice.value, weekendGuestPricePesewas: night ? weekendPrice.value : null, peakGuestPricePesewas: night ? peakPrice.value : null
  }
})
/** The rate is the same but Paystack's fee or the agreement changed since: guests keep paying the old price until it is worked out again */
const oldPrice = computed(() => !!data.value && priceNow.value.guestPricePesewas != null && !priceInputsChanged(priceNow.value, priceNext.value) && priceChanges(priceNow.value, priceNext.value).length > 0)
/** Working it out again is a choice while it's on sale; going on sale always does */
const priceMoves = computed(() => !!data.value && pricesToExplain(priceNow.value, priceNext.value, data.value.agreedPrices.length > 0).length > 0 && (!oldPrice.value || reprice.value || status.value !== 'published'))
/** A new unit under a company's agreed price (#920, D411): the card keeps the amount, so say what it becomes */
const agreedMoves = computed(() => !data.value || f.priceBasis === data.value.product.priceBasis
  ? []
  : data.value.agreedPrices.map(c => `${c.company}: ${formatCedis(c.unitPricePesewas)} ${priceBasisLabel(data.value!.product.priceBasis)} becomes ${formatCedis(c.unitPricePesewas)} ${priceBasisLabel(f.priceBasis)}`))
const saving = ref(false)
/** What ticking "as many as on its list" means today (#1118); the count is for the vehicle and seats last saved */
const fleetWords = computed(() => {
  const n = data.value?.fleetCars ?? 0
  const now = f.vehicle === (data.value?.product.vehicle ?? 'car') && f.maxGuests === data.value?.product.maxGuests
  return `Places at each time are its ${VEHICLES[f.vehicle].many} for exactly ${f.maxGuests ?? 'Max guests'} that can go${now ? `: ${n} today` : ', counted when you save'}. With none, this comes off sale.`
})
/** None to sell: known for the vehicle and seats last saved, and the server counts again */
const noCars = computed(() => f.fromFleet && f.kind === 'transfer' && f.priceBasis === 'car' && !data.value?.fleetCars && f.vehicle === (data.value?.product.vehicle ?? 'car') && f.maxGuests === data.value?.product.maxGuests)
// Live from the form; the server checks again when publishing
const blockers = computed(() => [
  ...(noCars.value ? [NO_CARS] : []),
  ...publishBlockers({
    rateInWriting: f.rateInWriting,
    termsOnFile: f.termsOnFile,
    testedOn: tested.value,
    guestPricePesewas: previewPrice.value,
    needsLicence: f.needsLicence,
    licenceOnFile: true,
    rateIsEstimate: f.rateIsEstimate,
    partnershipStatus: data.value?.partnership?.status ?? null
  }),
  // The partner's checks (#136, D166): what this product requires must be on file and in date
  ...(data.value?.partnership
    ? checkBlockers({ needsLicence: f.needsLicence, requiredChecks: f.requiredChecks }, (data.value?.checks ?? []).filter(x => x.expiresOn).map(x => ({ kind: x.kind, expiresOn: x.expiresOn! })), new Date().toISOString().slice(0, 10))
    : ownProductProblems({ needsLicence: f.needsLicence }))
])
// A water or tour product starts with what D7 asks: insurance and a licence (a boat's registration and life jackets on a cruise)
watch(() => f.needsLicence, (on) => {
  if (!on || f.requiredChecks.length || !data.value?.partnership) return
  f.requiredChecks = data.value.supplier.partnerType === 'cruise' ? ['boat_registration', 'life_jackets', 'insurance'] : ['gta_licence', 'insurance']
})
const CHECK_COLOR: Record<string, 'success' | 'warning' | 'error' | 'neutral'> = { valid: 'success', expiring: 'warning', expired: 'error', missing: 'neutral' }
const CHECK_WORD: Record<string, string> = { valid: 'In date', expiring: 'Runs out soon', expired: 'Ran out', missing: 'Not on file' }
function toggleCheck(kind: string, on: boolean) {
  f.requiredChecks = on ? [...new Set([...f.requiredChecks, kind])] : f.requiredChecks.filter(k => k !== kind)
}
const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean)

// Own cancellation terms (D62, #273): the partner's Schedule A row, what the partner keeps by days before.
// Off = the booking's terms (the occasion's policy). Guests get back what the partner doesn't keep (D75).
const own = reactive({ on: false, steps: [] as Array<{ minDaysBefore: number, partnerKeepsPercent: number }> })
watch(data, () => {
  const t = data.value?.product.partnerCancellation as Array<{ minDaysBefore: number, partnerKeepsPercent: number }> | null | undefined
  own.on = !!t?.length
  own.steps = t?.length ? t.map(x => ({ ...x })) : startScale([{ minDaysBefore: 3, partnerKeepsPercent: 0 }, { minDaysBefore: 0, partnerKeepsPercent: 100 }], percents.value)
}, { immediate: true })
const ownPreview = computed(() => own.on ? termsLine(ownTerms(own.steps)) : null)

// Who a stay suits (#208, D263): what the planner's suggestions read (D46 to D48)
const fit = reactive({ suits: [] as string[], feel: [] as string[], band: 'price' as string, together: '', comfortableFor: null as number | null, who: 'anyone' as string, cots: 'unsaid' as string })
watch(data, () => {
  const s = (data.value?.product.stayFit ?? {}) as { suits?: string[], feel?: string[], band?: string, together?: string | null, comfortableFor?: number, adultsOnly?: true, cots?: number }
  Object.assign(fit, { suits: [...(s.suits ?? [])], feel: [...(s.feel ?? [])], band: s.band ?? 'price', together: s.together ?? '', comfortableFor: s.comfortableFor ?? null, who: s.adultsOnly ? 'adults' : 'anyone', cots: s.cots == null ? 'unsaid' : String(s.cots) })
}, { immediate: true })
const fitOccasions = computed(() => {
  const known = data.value?.occasions ?? []
  // An occasion the fit names that no longer exists still shows, so it can be taken off
  const gone = fit.suits.filter(sl => !known.some(o => o.slug === sl)).map(sl => ({ slug: sl, name: `${sl} (no such occasion)`, status: 'gone' }))
  return [...known, ...gone]
})
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter(x => x !== v) : [...list, v])
// A select item can't have an empty value (Reka UI), so no band is 'price'
const BAND_ITEMS = [{ label: 'Let the price decide', value: 'price' }, ...STAY_BANDS]
// Who may stay (#866, D375): a select item can't be empty, so a cot count nobody has given is 'unsaid'
const WHO_ITEMS = [{ label: 'Anyone', value: 'anyone' }, { label: 'Adults only', value: 'adults' }]
const COT_ITEMS = [{ label: 'Not said', value: 'unsaid' }, { label: 'None', value: '0' }, ...Array.from({ length: COTS_MOST }, (_, i) => ({ label: String(i + 1), value: String(i + 1) }))]
const fitNoSuits = computed(() => !fit.suits.length)
const fitNow = () => ({
  suits: [...fit.suits].sort(),
  feel: [...fit.feel].sort(),
  band: fit.band === 'price' ? null : fit.band,
  together: fit.together.trim().toLowerCase() || null,
  // Locked with no Max guests: nothing to be fewer than
  comfortableFor: f.maxGuests ? (fit.comfortableFor || null) : null,
  adultsOnly: fit.who === 'adults',
  cots: fit.who === 'adults' || fit.cots === 'unsaid' ? null : Number(fit.cots)
})
const fitSaved = computed(() => {
  const s = (data.value?.product.stayFit ?? {}) as { suits?: string[], feel?: string[], band?: string, together?: string | null, comfortableFor?: number, adultsOnly?: true, cots?: number }
  return { suits: [...(s.suits ?? [])].sort(), feel: [...(s.feel ?? [])].sort(), band: s.band ?? null, together: s.together ?? null, comfortableFor: s.comfortableFor ?? null, adultsOnly: !!s.adultsOnly, cots: s.cots ?? null }
})
/** Sent only when changed, as photos are: a save that doesn't touch it leaves a never-set fit null for the seed (D263) */
function fitBody() {
  const now = fitNow()
  return JSON.stringify(now) === JSON.stringify(fitSaved.value) ? {} : { stayFit: now }
}

/* Guests go to it, so it has a gate (#1307); what is typed for a kind not saved yet waits for the save */
const hasGate = computed(() => ['experience', 'meal', 'day_pass', 'stay_night'].includes(f.kind) && data.value?.product.kind === f.kind)
/** The gate's own save put this product's words and pin in step, so what is typed here is still the latest: only the version read moves on */
async function gateSaved() {
  const { product: now } = await $fetch<NonNullable<typeof data.value>>(`/api/host/${slug.value}/products/${id.value}`)
  if (!data.value) return
  data.value.product.updatedAt = now.updatedAt
  data.value.product.meetingPoint = now.meetingPoint
  data.value.product.lat = now.lat
  data.value.product.lng = now.lng
}
async function save(extra: Record<string, unknown> = {}) {
  // Taking it off sale never waits for a reason: the server keeps the price when the rate is the same
  if (priceMoves.value && !oldPrice.value && reason.value.trim().length < 3) {
    toast.add({ title: 'Say why the price changes', description: 'Under Price, in a few words.', color: 'error' })
    document.getElementById('price-reason')?.focus()
    return
  }
  saving.value = true
  try {
    const answer = await $fetch<{ bookableThemes?: Array<{ name: string }> }>(`/api/host/${slug.value}/products/${id.value}`, {
      method: 'PATCH',
      body: {
        seenAt: data.value?.product.updatedAt,
        ...(agreedMoves.value.length ? { agreedSeen: data.value!.agreedPrices.map(c => c.cardId) } : {}),
        ...(priceMoves.value && reason.value.trim() ? { reason: reason.value.trim() } : {}), ...(reprice.value ? { reprice: true } : {}),
        name: f.name, description: f.description || null, kind: f.kind, priceBasis: f.priceBasis, bookingMode: f.bookingMode,
        netRatePesewas: toPesewas(f.netRate), publicPricePesewas: toPesewas(f.publicPrice), markupPercent: f.markupPercent,
        rateIsEstimate: f.rateIsEstimate, included: lines(f.included), excluded: lines(f.excluded), ...(photosChanged.value ? { photos: photos.value } : {}), ...(scenesChanged.value ? { scenes: scenes.value } : {}),
        ...(hasGate.value ? {} : { meetingPoint: f.meetingPoint || null, ...placeBody() }), durationMinutes: f.durationMinutes || null,
        minGuests: f.minGuests, maxGuests: f.maxGuests || null, ...(f.kind === 'stay_night' ? { minNights: f.minNights || 1 } : {}), noticeHours: f.noticeHours, dailyInstantAllotment: f.dailyInstantAllotment,
        ...(f.kind === 'transfer' && f.priceBasis === 'car' ? { airportPickup: f.airportPickup, airportDropoff: f.airportDropoff, bagsPerCar: f.airportPickup || f.airportDropoff ? f.bagsPerCar || null : null, childSeats: f.airportPickup || f.airportDropoff ? f.childSeats : null, pickupWaitMinutes: f.airportPickup ? f.pickupWaitMinutes : null, dropoffLeadMinutes: f.airportDropoff ? f.dropoffLeadMinutes : null, vehicle: f.vehicle, ride: f.ride.trim() || null, fromFleet: f.fromFleet, tripPriced: f.fromFleet && f.tripPriced } : { airportPickup: false, airportDropoff: false }),
        needsLicence: f.needsLicence, rateInWriting: f.rateInWriting, termsOnFile: f.termsOnFile, ...(data.value?.partnership ? { requiredChecks: f.requiredChecks } : {}),
        partnerCancellation: own.on ? own.steps : null,
        ...ratesBody(),
        ...(f.kind === 'stay_night' && f.priceBasis === 'night' ? { partOfProductId: f.partOf === 'none' ? null : f.partOf } : {}),
        ...(f.kind === 'stay_night' && data.value?.product.kind === 'stay_night' ? fitBody() : {}),
        ...extra
      }
    })
    await refresh()
    toast.add({ title: extra.status === 'published' ? 'Published' : extra.status === 'unpublished' ? 'Unpublished' : 'Saved', color: 'success' })
    // Off sale while a bookable occasion still names it (#428, D135): said here, flagged for 82Brands in System → Themes
    if (answer?.bookableThemes?.length) toast.add({ title: 'An occasion guests can book still has this', description: `${answer.bookableThemes.map(t => t.name).join(', ')} now shows this stop without a price, until it's published again or taken out of the occasion.`, color: 'warning' })
  } catch (caught) {
    const e = asApiError(caught)
    // Two-step sign-in says where to turn it on in its message
    toast.add({ title: e?.data?.statusMessage ?? 'Could not save', description: e?.data?.data?.blockers?.join('; ') ?? (e?.data?.message !== e?.data?.statusMessage ? e?.data?.message : undefined), color: 'error' })
  } finally {
    saving.value = false
  }
}

// Schedule
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const today = new Date().toISOString().slice(0, 10)
const rule = reactive({ days: [6, 0] as number[], times: '10:00', capacity: 20, minNights: null as number | null, validFrom: today, validTo: '' })
const exception = reactive({ onDate: today, closed: true, capacity: null as number | null, note: '' })
function toggleDay(d: number) {
  rule.days = rule.days.includes(d) ? rule.days.filter(x => x !== d) : [...rule.days, d]
}
const ruleClash = computed(() => rule.days.length && data.value
  ? ruleClashMessage(data.value.rules, { daysOfWeek: [...rule.days].sort(), startTimes: rule.times.split(/[,\s]+/).filter(Boolean).sort(), capacityPerSlot: rule.capacity, validFrom: rule.validFrom, validTo: rule.validTo || null })
  : null)
async function addRule() {
  if (ruleClash.value) {
    toast.add({ title: ruleClash.value, color: 'error' })
    return
  }
  try {
    await $fetch(`/api/host/${slug.value}/products/${id.value}/rules`, {
      method: 'POST',
      body: {
        daysOfWeek: rule.days,
        startTimes: rule.times.split(/[,\s]+/).filter(Boolean),
        capacityPerSlot: rule.capacity,
        ...(f.kind === 'stay_night' && rule.minNights ? { minNights: rule.minNights } : {}),
        validFrom: rule.validFrom,
        validTo: rule.validTo || null
      }
    })
    await refresh()
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.data?.statusMessage ?? 'Could not add the rule', color: 'error' })
  }
}
async function setShowPlaces(on: boolean) {
  try {
    await $fetch(`/api/host/${slug.value}/products/${id.value}`, { method: 'PATCH', body: { showPlaces: on } })
    await refresh()
  }
  catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.data?.statusMessage ?? 'Could not save that', color: 'error' })
  }
}
async function removeRule(ruleId: string) {
  try {
    await $fetch(`/api/host/${slug.value}/products/${id.value}/rules/${ruleId}`, { method: 'DELETE' })
    await refresh()
  }
  catch (caught) {
    // A public hunt keeps its days (#1114): said, or the button would seem to do nothing
    toast.add({ title: asApiError(caught)?.data?.statusMessage ?? 'Could not remove the rule', color: 'error' })
  }
}
async function addException() {
  try {
    await $fetch(`/api/host/${slug.value}/products/${id.value}/exceptions`, {
      method: 'POST',
      body: { onDate: exception.onDate, closed: exception.closed || !!data.value?.product.fromFleet, capacity: exception.closed || data.value?.product.fromFleet ? null : exception.capacity, note: exception.note || null }
    })
    await refresh()
  } catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.data?.statusMessage ?? 'Could not save the date', color: 'error' })
  }
}
async function removeException(exId: string) {
  try {
    await $fetch(`/api/host/${slug.value}/products/${id.value}/exceptions/${exId}`, { method: 'DELETE' })
    await refresh()
  }
  catch (caught) {
    // A public hunt keeps its days (#1114): said, or the button would seem to do nothing
    toast.add({ title: asApiError(caught)?.data?.statusMessage ?? 'Could not remove the date', color: 'error' })
  }
}

const KIND_ITEMS = [
  { label: 'Experience', value: 'experience' }, { label: 'Meal', value: 'meal' }, { label: 'Day pass', value: 'day_pass' },
  { label: 'Night\'s stay', value: 'stay_night' }, { label: 'Transfer', value: 'transfer' }, { label: 'Add-on', value: 'add_on' }
]
const BASIS_ITEMS = [{ label: 'Per person', value: 'per_person' }, { label: 'Per group', value: 'group' }, { label: 'Per car', value: 'car' }, { label: 'Per night', value: 'night' }]
const VEHICLE_ITEMS = VEHICLE_KINDS.map(k => ({ label: VEHICLES[k].name, value: k }))
const SCENE_ITEMS = SCENE_SPREADS.map(s => ({ label: s.label, value: s.value }))
const MODE_ITEMS = [{ label: 'Instant', value: 'instant' }, { label: 'On request', value: 'on_request' }, { label: 'By quote', value: 'quote' }]
</script>

<template>
  <UDashboardPanel id="catalogue-product">
    <template #header>
      <UDashboardNavbar :title="data?.product.name ?? 'Product'">
        <template #leading>
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" :to="`/admin/${slug}/catalogue`" aria-label="Back to catalogue" />
        </template>
        <template #right>
          <UButton
            v-if="data"
            :to="`/experiences/${data.product.slug}${status === 'published' ? '' : '?preview=1'}`"
            target="_blank"
            icon="i-lucide-external-link"
            color="neutral"
            variant="outline"
            label="Guest page"
          />
          <UButton v-if="canEdit" :loading="saving" label="Save" @click="save()" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load the product" :description="error.statusMessage || error.message" />

      <div v-else-if="data" class="grid gap-6 lg:grid-cols-[1fr_20rem] max-w-6xl">
        <div class="space-y-6 min-w-0">
          <UCard>
            <template #header>
              <h2 class="font-semibold">Details</h2>
              <p class="text-sm text-muted">Supplied by {{ data.supplier.name }}</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <UFormField label="Name"><UInput v-model="f.name" class="w-full" /></UFormField>
              <UFormField label="What guests get" hint="A sentence or two, answer first">
                <UTextarea v-model="f.description" :rows="3" autoresize class="w-full" />
              </UFormField>
              <div class="grid gap-3 sm:grid-cols-3">
                <UFormField label="Kind"><USelect v-model="f.kind" :items="KIND_ITEMS" class="w-full" /></UFormField>
                <UFormField label="Priced"><USelect v-model="f.priceBasis" :items="BASIS_ITEMS" class="w-full" /></UFormField>
                <UFormField label="Booking"><USelect v-model="f.bookingMode" :items="MODE_ITEMS" class="w-full" /></UFormField>
              </div>
            </fieldset>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Price</h2>
              <p class="text-sm text-muted">
                {{ commission ? 'This partner sets the public price; we keep a commission.' : `Enter the partner's net rate. The guest price adds our markup and Paystack's ${feeWords}, rounded up to the cedi.` }}
              </p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <div class="grid gap-3 sm:grid-cols-3">
                <UFormField v-if="!commission" label="Partner's net rate (GH₵)">
                  <UInputNumber v-model="f.netRate" :min="0" :step="1" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" />
                </UFormField>
                <UFormField v-else label="Partner's public price (GH₵)">
                  <UInputNumber v-model="f.publicPrice" :min="0" :step="1" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" />
                </UFormField>
                <UFormField v-if="!commission" label="Markup (%)" :help="`Whole percents, ${percentBounds('markup', percents).join(' to ')}`">
                  <UInputNumber v-model="f.markupPercent" :step-snapping="false" :min="percentLimits('markup', percents, [data?.product.markupPercent])[0]" :max="percentLimits('markup', percents, [data?.product.markupPercent])[1]" class="w-full" />
                </UFormField>
                <div class="rounded-md bg-elevated p-3">
                  <p class="text-xs text-muted">Guest price</p>
                  <p class="text-lg font-semibold text-highlighted">{{ formatCedis(previewPrice) ?? '—' }} <span class="text-sm font-normal text-muted">{{ priceBasisLabel(f.priceBasis) }}</span></p>
                  <dl v-if="previewParts" class="mt-1 grid grid-cols-[1fr_auto] gap-x-3 text-xs text-muted">
                    <template v-for="t in previewParts.taxes" :key="t.key"><dt>{{ t.label }} {{ percentOf(t.rateBp) }} in it</dt><dd class="text-right tabular-nums">−{{ formatCedis(t.amountPesewas) }}</dd></template>
                    <dt>Paystack fee {{ feeWords }}</dt><dd class="text-right tabular-nums">−{{ formatCedis(previewParts.feePesewas) }}</dd>
                    <dt>{{ commission ? 'The partner, after our commission' : 'The partner\'s rate' }}</dt><dd class="text-right tabular-nums">−{{ formatCedis(previewParts.partnerPesewas) }}</dd>
                    <dt class="font-medium text-default">We keep</dt><dd class="text-right font-medium tabular-nums" :class="previewParts.keptPesewas < 0 ? 'text-error' : 'text-default'">{{ previewParts.keptPesewas < 0 ? `−${formatCedis(-previewParts.keptPesewas)}` : formatCedis(previewParts.keptPesewas) }}</dd>
                  </dl>
                  <!-- Taxes come out of the price (D215): a markup that covered the fee may not cover them (#549) -->
                  <p v-if="previewParts && previewParts.keptPesewas < 0" class="mt-2 text-xs text-error">We lose {{ formatCedis(-previewParts.keptPesewas) }} on each sale once taxes are taken out. Raise the markup to keep something.</p>
                </div>
              </div>
              <!-- Weekend and peak nights (#209, D313): settings of this stay -->
              <div v-if="byNight" class="space-y-3 rounded-md border border-default p-3">
                <div>
                  <h3 class="text-sm font-semibold">Weekend and peak nights</h3>
                  <p class="text-sm text-muted">The rate above is the weekday rate. Leave a rate empty and those nights cost the same as a weekday. New quotes and bookings follow a change; a booking keeps the price it was made at.</p>
                </div>
                <div class="grid gap-3 sm:grid-cols-3">
                  <UFormField label="Weekend rate (GH₵)"><UInputNumber v-model="f.weekendRate" :min="0" :step="1" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="As weekday" class="w-full" /></UFormField>
                  <UFormField label="Peak rate (GH₵)"><UInputNumber v-model="f.peakRate" :min="0" :step="1" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="As usual" class="w-full" /></UFormField>
                  <UFormField label="Fewest nights at peak"><UInputNumber v-model="f.peakMinNights" :min="1" :max="30" placeholder="As usual" class="w-full" /></UFormField>
                </div>
                <p class="text-sm">
                  Guests pay <b>{{ formatCedis(previewPrice) ?? '—' }}</b> a weekday night, <b>{{ formatCedis(weekendPrice ?? previewPrice) ?? '—' }}</b> a weekend night and <b>{{ formatCedis(peakPrice ?? weekendPrice ?? previewPrice) ?? '—' }}</b> a peak night.
                </p>
                <div>
                  <p id="weekend-nights" class="text-sm font-medium">Weekend nights</p>
                  <div class="mt-1 flex flex-wrap gap-1.5" role="group" aria-labelledby="weekend-nights">
                    <UButton
                      v-for="d in [1, 2, 3, 4, 5, 6, 0]" :key="d" size="xs" :color="f.weekendNights.includes(d) ? 'primary' : 'neutral'" :variant="f.weekendNights.includes(d) ? 'solid' : 'outline'"
                      :aria-pressed="f.weekendNights.includes(d)" @click="f.weekendNights = f.weekendNights.includes(d) ? f.weekendNights.filter(x => x !== d) : [...f.weekendNights, d]"
                    >{{ DAYS[d] }}</UButton>
                  </div>
                  <p class="mt-1 text-xs text-muted">A night is the day it starts on: Friday is Friday into Saturday.</p>
                </div>
                <div>
                  <p class="text-sm font-medium">Peak dates</p>
                  <ul v-if="f.peakDates.length" class="mt-1 space-y-1" aria-label="Peak dates">
                    <li v-for="(d, i) in f.peakDates" :key="d.from" class="flex items-center justify-between gap-3 text-sm">
                      <span :class="{ 'text-muted': d.to < today }">{{ peakDatesLine(d) }}{{ d.to < today ? ' (past)' : '' }}</span>
                      <UButton size="xs" color="error" variant="ghost" :aria-label="`Remove ${d.name}`" @click="f.peakDates = f.peakDates.filter((_, x) => x !== i)">Remove</UButton>
                    </li>
                  </ul>
                  <p v-else class="text-sm text-muted">None yet. The peak rate needs its dates.</p>
                  <div class="mt-2 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
                    <UFormField label="Name" hint="Guests see it"><UInput v-model="newPeak.name" placeholder="Easter" class="w-full" /></UFormField>
                    <UFormField label="First night"><UInput v-model="newPeak.from" type="date" class="w-full" /></UFormField>
                    <UFormField label="Last night"><UInput v-model="newPeak.to" type="date" class="w-full" /></UFormField>
                    <UButton color="neutral" variant="outline" icon="i-lucide-plus" :disabled="!newPeak.from || !newPeak.name.trim()" @click="addPeak">Add</UButton>
                  </div>
                  <p v-if="peakError" class="mt-1 text-sm text-error" role="alert">{{ peakError }}</p>
                </div>
                <p v-if="ratesError" class="text-sm text-error" role="alert">{{ ratesError }}</p>
              </div>
              <UCheckbox v-if="oldPrice && status === 'published'" v-model="reprice" name="reprice" :label="`Work the guest price out again: ${formatCedis(previewPrice) ?? 'no price'}`" :description="`Guests pay ${formatCedis(data.product.guestPricePesewas)} now. Paystack's fee or the agreement changed since it was set.`" />
              <!-- Changing a price (#710, D326): two-step sign-in and a reason; bookings already made keep theirs -->
              <UFormField v-if="priceMoves" label="Why does the price change?" name="price-reason" help="Kept in the price history below. You need two-step sign-in on. Bookings already made keep their price.">
                <UInput id="price-reason" v-model="reason" maxlength="300" class="w-full" />
              </UFormField>
              <div v-if="agreedMoves.length" class="text-sm text-warning" role="status">
                <p>This also changes agreed prices with companies. If that isn't what you agreed, change their rate card too.</p>
                <ul class="list-disc pl-5"><li v-for="(words, i) in agreedMoves" :key="i">{{ words }}</li></ul>
              </div>
              <USwitch v-model="f.rateIsEstimate" label="This rate is an estimate" description="Turn off once the partner's rate is in writing." />
            </fieldset>
            <details v-if="data.priceHistory.length" class="mt-4 text-sm">
              <summary class="cursor-pointer text-muted">Price history ({{ data.priceHistory.length }})</summary>
              <ul class="mt-2 space-y-2 text-muted">
                <li v-for="h in data.priceHistory" :key="h.id">
                  {{ h.at.slice(0, 16).replace('T', ' ') }} · {{ h.by }} · “{{ h.reason }}”
                  <span v-for="c in h.changes" :key="c.field" class="block">{{ c.label }}: {{ c.before }} → {{ c.after }}</span>
                </li>
              </ul>
            </details>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Photos</h2>
              <p class="text-sm text-muted">Paste a photo's https link and say what it shows. {{ data.partnership ? 'The partner can upload its own from Your experiences; you see them before guests do. ' : '' }}The first is the cover on cards, the planner and the product page. Stock photos are fine for testing; real ones replace them before go-live (#50).</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <ul v-if="photos.length" class="space-y-2" aria-label="Photos">
                <li v-for="(p, i) in photos" :key="p.src" class="flex items-center gap-3 rounded-md border border-default p-2">
                  <img :src="photoSrc(p.src, 160)" alt="" class="size-16 shrink-0 rounded object-cover bg-elevated" loading="lazy">
                  <div class="min-w-0 flex-1 text-sm">
                    <p class="font-medium text-highlighted">{{ i === 0 ? 'Cover: ' : '' }}{{ p.alt }}</p>
                    <p v-if="p.credit" class="text-muted">{{ p.credit }}</p>
                    <p class="truncate text-xs text-muted">{{ ownPhotoId(p.src) ? `Uploaded by ${data.supplier.name}` : p.src }}</p>
                  </div>
                  <UButton v-if="i > 0" size="xs" color="neutral" variant="outline" :aria-label="`Make ${p.alt} the cover`" @click="makeCover(i)">Make cover</UButton>
                  <UButton size="xs" color="error" variant="ghost" :aria-label="`Remove ${p.alt}`" @click="removePhoto(i)">Remove</UButton>
                </li>
              </ul>
              <p v-else class="text-sm text-muted">No photos yet. Guests see a drawing of the lake instead.</p>
              <div v-if="photos.length < MAX_PHOTOS" class="grid gap-3 sm:grid-cols-3">
                <UFormField label="Photo link"><UInput v-model="newPhoto.src" placeholder="https://…" class="w-full" /></UFormField>
                <UFormField label="What it shows"><UInput v-model="newPhoto.alt" placeholder="A boat on the Volta at sunset" class="w-full" /></UFormField>
                <UFormField label="Credit" hint="Optional"><UInput v-model="newPhoto.credit" placeholder="Name on Unsplash" class="w-full" /></UFormField>
              </div>
              <div v-if="photos.length < MAX_PHOTOS" class="flex flex-wrap items-center gap-3">
                <UButton color="neutral" variant="outline" icon="i-lucide-image-plus" :disabled="!newPhoto.src.trim()" @click="addPhoto">Add photo</UButton>
                <p v-if="photoError" class="text-sm text-error" role="alert">{{ photoError }}</p>
                <p v-else-if="photosChanged" class="text-sm text-muted">Save to keep the photo changes.</p>
              </div>
            </fieldset>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Look around</h2>
              <p class="text-sm text-muted">Places guests can turn round in before they book: a 360 photo, a phone panorama or a wide photo, by link. The page says which it is. The photo's host must let other sites read it, or guests see it flat.</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <ul v-if="scenes.length" class="space-y-2" aria-label="Places to look around">
                <li v-for="(s, i) in scenes" :key="s.src" class="flex items-center gap-3 rounded-md border border-default p-2">
                  <img :src="photoSrc(s.src, 160)" alt="" class="size-16 shrink-0 rounded object-cover bg-elevated" loading="lazy">
                  <div class="min-w-0 flex-1 text-sm">
                    <p class="font-medium text-highlighted">{{ s.name }}</p>
                    <p class="text-muted">{{ sceneKind(s.spread) }} · {{ s.alt }}</p>
                  </div>
                  <UButton size="xs" color="error" variant="ghost" :aria-label="`Remove ${s.name}`" @click="scenes.splice(i, 1)">Remove</UButton>
                </li>
              </ul>
              <p v-else class="text-sm text-muted">None yet, so guests don't see Look around.</p>
              <template v-if="scenes.length < MAX_SCENES">
                <div class="grid gap-3 sm:grid-cols-2">
                  <UFormField label="Name of the place"><UInput v-model="newScene.name" :maxlength="40" placeholder="The top deck" class="w-full" /></UFormField>
                  <UFormField label="Kind of photo"><USelect v-model="newScene.spread" :items="SCENE_ITEMS" class="w-full" /></UFormField>
                  <UFormField label="Link to the photo"><UInput v-model="newScene.src" placeholder="https://…" class="w-full" /></UFormField>
                  <UFormField label="What you can see there"><UInput v-model="newScene.alt" :maxlength="200" placeholder="Chairs in rows under a white canopy" class="w-full" /></UFormField>
                  <UFormField label="Who took it" hint="Optional"><UInput v-model="newScene.credit" :maxlength="120" class="w-full" /></UFormField>
                </div>
                <div class="flex flex-wrap items-center gap-3">
                  <UButton color="neutral" variant="outline" icon="i-lucide-rotate-3d" :disabled="!newScene.src.trim()" @click="addScene">Add place</UButton>
                  <p v-if="sceneError" class="text-sm text-error" role="alert">{{ sceneError }}</p>
                  <p v-else-if="scenesChanged" class="text-sm text-muted">Save to keep these changes.</p>
                </div>
              </template>
            </fieldset>
            <!-- The treasure trail (#128) has a page of its own -->
            <USeparator class="my-4" />
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-sm text-muted">Stories and viewpoints pinned along the way, found on a phone.</p>
              <UButton color="neutral" variant="outline" icon="i-lucide-gem" :to="`/admin/${slug}/catalogue/trails/${id}`" label="Treasure trail" />
            </div>
          </UCard>

          <!-- Where guests meet (#1307, design D): saved on its own, so the page's Save never undoes a gate pinned meanwhile -->
          <HostGate v-if="hasGate && data" :key="`${id}-${data.product.kind}`" :slug="slug" :product="id" :can-edit="canEdit" @saved="gateSaved" />

          <UCard>
            <template #header><h2 class="font-semibold">Included and logistics</h2></template>
            <fieldset :disabled="!canEdit" class="space-y-4">
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField label="Included" hint="One per line"><UTextarea v-model="f.included" :rows="4" class="w-full" /></UFormField>
                <UFormField label="Not included" hint="One per line"><UTextarea v-model="f.excluded" :rows="4" class="w-full" /></UFormField>
              </div>
              <!-- A ride, or an extra, has no gate: a line of words and a pin as before. Everything else: Where guests meet, below (#1307) -->
              <UFormField v-if="!hasGate" label="Meeting point"><UInput v-model="f.meetingPoint" class="w-full" /></UFormField>
              <div class="grid gap-3 sm:grid-cols-2">
                <UFormField v-if="!hasGate" label="Where on the map" hint="Latitude, longitude: copy from Google Maps" :error="placeError ?? undefined"><UInput v-model="f.place" placeholder="6.2546, 0.0839" class="w-full" /></UFormField>
                <UFormField label="Outdoors" hint="Weather warnings for guests (#135)"><USwitch v-model="f.outdoors" label="Happens outdoors" /></UFormField>
                <UFormField v-if="data?.partnership" label="Photos" hint="The photographer's set in the group's album (#587)"><USwitch v-model="f.deliversPhotos" label="Delivers photos to the group's album" /></UFormField>
              </div>
              <div v-if="f.outdoors" class="grid gap-3 sm:grid-cols-2">
                <UFormField label="Warn guests at rain of (mm in an hour)" hint="The partner's line; empty = not rain"><UInputNumber v-model="f.weatherRainMm" :min="0.1" :step="0.5" :step-snapping="false" class="w-full" /></UFormField>
                <UFormField label="Warn guests at wind of (km/h)" hint="The partner's line; empty = not wind"><UInputNumber v-model="f.weatherWindKmh" :min="1" class="w-full" /></UFormField>
              </div>
              <div class="grid gap-3 grid-cols-2" :class="f.kind === 'stay_night' ? 'sm:grid-cols-3 lg:grid-cols-6' : 'sm:grid-cols-5'">
                <UFormField label="Minutes"><UInputNumber v-model="f.durationMinutes" :min="5" class="w-full" /></UFormField>
                <UFormField label="Min guests"><UInputNumber v-model="f.minGuests" :min="1" class="w-full" /></UFormField>
                <UFormField label="Max guests"><UInputNumber v-model="f.maxGuests" :min="1" class="w-full" /></UFormField>
                <UFormField v-if="f.kind === 'stay_night'" label="Min nights" hint="Any arrival day"><UInputNumber v-model="f.minNights" :min="1" :max="30" class="w-full" /></UFormField>
                <UFormField label="Notice (hours)"><UInputNumber v-model="f.noticeHours" :min="0" class="w-full" /></UFormField>
                <UFormField label="Instant per day" hint="0 = no limit; past it, on request"><UInputNumber v-model="f.dailyInstantAllotment" :min="0" class="w-full" /></UFormField>
              </div>
              <!-- The same ride in several vehicles (#1012, D419): each is a product of its own, and the guest picks one -->
              <div v-if="f.kind === 'transfer' && f.priceBasis === 'car'" class="grid gap-3 rounded-lg border border-default p-3 sm:grid-cols-2">
                <UFormField label="Vehicle" help="Max guests is how many people one takes."><USelect v-model="f.vehicle" :items="VEHICLE_ITEMS" class="w-full" /></UFormField>
                <UFormField label="Ride guests choose it for" hint="Optional" help="Give each vehicle for the same ride the same words here. In the planner and on the in-stay menu guests see one line and pick the vehicle."><UInput v-model="f.ride" :maxlength="60" placeholder="Ride back to Accra" class="w-full" /></UFormField>
                <!-- As many places as the supplier has such cars that can go (#1118, D527) -->
                <UCheckbox v-model="f.fromFleet" class="sm:col-span-2" :label="`As many as ${data.supplier.name} has on its list of cars`" :description="fleetWords" />
                <UCheckbox v-if="f.fromFleet" v-model="f.tripPriced" :disabled="f.airportPickup || f.airportDropoff" class="sm:col-span-2" label="Priced by the trip" description="Each booking costs what the owner's car and the kilometres come to, with our markup and Paystack's fee on top. The rate above is then only the least a trip can cost, worked out as you save." />
              </div>
              <!-- Airport pick-ups (#540, D262): a car transfer that asks each arrival for its flight -->
              <div v-if="f.kind === 'transfer' && f.priceBasis === 'car'" class="space-y-3 rounded-lg border border-default p-3">
                <UCheckbox v-model="f.airportPickup" :disabled="f.airportDropoff" label="Picks up from the airport" description="Guests give each arrival's flight number, landing time, people, children's seats and big bags. Max guests is the seats in a car." />
                <UCheckbox v-model="f.airportDropoff" :disabled="f.airportPickup" label="Drops off at the airport for the flight home" description="Guests give each flight's number and when it leaves, and the car's time is worked back from it. A pick-up and a drop-off are two products, each with its own price." />
                <div v-if="f.airportPickup || f.airportDropoff" class="grid gap-3 grid-cols-2 sm:grid-cols-3">
                  <UFormField label="Big bags a car" hint="System → Planner's when empty"><UInputNumber v-model="f.bagsPerCar" :min="1" :max="20" class="w-full" /></UFormField>
                  <UFormField label="Children's seats" hint="How many you have; 0 = none, empty = not said"><UInputNumber v-model="f.childSeats" :min="0" :max="20" class="w-full" /></UFormField>
                  <UFormField v-if="f.airportDropoff" label="Minutes before the flight" hint="At the airport by then; System → Planner's when empty"><UInputNumber v-model="f.dropoffLeadMinutes" :min="60" :max="360" class="w-full" /></UFormField>
                  <UFormField v-if="f.airportPickup" label="Minutes after landing" hint="Until the car leaves; System → Planner's when empty"><UInputNumber v-model="f.pickupWaitMinutes" :min="0" :max="180" class="w-full" /></UFormField>
                </div>
              </div>
            </fieldset>
          </UCard>

          <UCard v-if="f.kind === 'stay_night' && data.product.kind === 'stay_night' && f.priceBasis === 'night'">
            <template #header>
              <h2 class="font-semibold">Part of another stay</h2>
              <p class="text-sm text-muted">For a suite you also sell as separate rooms (D314). On any night, booking the suite takes its rooms, and booking a room takes the suite. The rooms don't take each other.</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-3">
              <template v-if="data.parts.length">
                <p class="text-sm">Sold whole here, or as its parts:</p>
                <ul class="space-y-1 text-sm">
                  <li v-for="p in data.parts" :key="p.id"><NuxtLink :to="`/admin/${slug}/catalogue/products/${p.id}`" class="text-primary underline">{{ p.name }}</NuxtLink></li>
                </ul>
              </template>
              <UFormField v-else label="It is part of" description="The whole stay that uses the same space">
                <USelect v-model="f.partOf" :items="wholeItems" class="w-full sm:w-80" />
              </UFormField>
              <p class="text-sm text-muted">Closing a room on its Schedule stops it being sold alone and leaves the suite on sale. Only a booking blocks the others.</p>
            </fieldset>
          </UCard>

          <AdminStayChannels v-if="data.product.kind === 'stay_night' && data.product.priceBasis === 'night'" :host="slug" :stay="id" />

          <UCard v-if="f.kind === 'stay_night' && data.product.kind === 'stay_night'">
            <template #header>
              <h2 class="font-semibold">Who it suits</h2>
              <p class="text-sm text-muted">Who may stay is a rule: a group with children is never offered a stay for adults only. The rest is taste: the planner suggests the stay that fits the guest's occasion, group, spend and feel from these (D46). The guest can always pick another.</p>
            </template>
            <fieldset :disabled="!canEdit" class="relative space-y-4">
              <legend class="sr-only">Who it suits</legend>
              <div class="grid gap-3 sm:grid-cols-3">
                <UFormField label="Who may stay" description="Its page says so, and children are never offered it">
                  <USelect v-model="fit.who" :items="WHO_ITEMS" class="w-full" />
                </UFormField>
                <UFormField label="Cots" :description="fit.who === 'adults' ? 'None: it takes adults only' : 'With None, a guest who asks is told'">
                  <USelect v-model="fit.cots" :items="COT_ITEMS" :disabled="fit.who === 'adults'" class="w-full" />
                </UFormField>
              </div>
              <div>
                <p id="fit-suits" class="text-sm font-medium">Occasions</p>
                <div class="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="fit-suits">
                  <UButton
                    v-for="o in fitOccasions" :key="o.slug" size="sm" :variant="fit.suits.includes(o.slug) ? 'solid' : 'outline'" :color="fit.suits.includes(o.slug) ? 'primary' : 'neutral'"
                    :aria-pressed="fit.suits.includes(o.slug)" @click="fit.suits = toggle(fit.suits, o.slug)"
                  >
                    {{ o.name }}<span v-if="o.status === 'interest'" class="sr-only"> (not bookable yet)</span><span v-else-if="o.status === 'hidden'" class="sr-only"> (hidden)</span>
                    <UBadge v-if="o.status === 'interest' || o.status === 'hidden'" size="sm" color="neutral" variant="subtle" aria-hidden="true">{{ o.status === 'interest' ? 'interest' : 'hidden' }}</UBadge>
                  </UButton>
                </div>
                <p v-if="fitNoSuits" class="mt-2 text-sm text-muted">With no occasion, the planner can still suggest it for size and spend, but never as made for the trip.</p>
              </div>
              <div>
                <p id="fit-feel" class="text-sm font-medium">Feel</p>
                <div class="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="fit-feel">
                  <UButton
                    v-for="o in STAY_FEELS" :key="o.value" size="sm" :variant="fit.feel.includes(o.value) ? 'solid' : 'outline'" :color="fit.feel.includes(o.value) ? 'primary' : 'neutral'"
                    :aria-pressed="fit.feel.includes(o.value)" @click="fit.feel = toggle(fit.feel, o.value)"
                  >
                    {{ o.label }}
                  </UButton>
                </div>
                <p class="mt-2 text-sm text-muted">Guests ask for Quiet or Lively; the others describe it.</p>
              </div>
              <div class="grid gap-3 sm:grid-cols-3">
                <UFormField label="Price band" description="What guests asking for Light, Middle or A treat see">
                  <USelect v-model="fit.band" :items="BAND_ITEMS" class="w-full" />
                </UFormField>
                <UFormField label="Booked together as" description="Units at one place share it; empty for none">
                  <UInput v-model="fit.together" class="w-full" />
                </UFormField>
                <UFormField label="Best for" :description="f.maxGuests ? `Fewer than it sleeps (${f.maxGuests}); empty = all` : 'Set Max guests first'">
                  <UInputNumber v-model="fit.comfortableFor" :min="1" :max="f.maxGuests ?? undefined" :disabled="!f.maxGuests" class="w-full" />
                </UFormField>
              </div>
              <div v-if="data.togetherKeys.length" class="text-sm">
                <p class="text-muted">Keys your other stays use:</p>
                <ul class="mt-1 space-y-1">
                  <li v-for="k in data.togetherKeys" :key="k.key" class="flex flex-wrap items-center gap-2">
                    <UButton size="xs" variant="link" class="px-0" @click="fit.together = k.key">{{ k.key }}</UButton>
                    <span class="text-muted">{{ k.stays.join(', ') }}</span>
                  </li>
                </ul>
              </div>
              <p class="text-sm text-muted">With no band, the price a guest a night decides it, with the limits in System → Suggestions. Save to keep the change.</p>
            </fieldset>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Own cancellation terms</h2>
              <p class="text-sm text-muted">Only where the partner's Schedule A row gives this product shorter terms than the occasion's (D62). Guests get back what the partner doesn't keep.</p>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-3">
              <USwitch v-model="own.on" label="This product has its own cancellation terms" />
              <template v-if="own.on">
                <div v-for="(st, i) in own.steps" :key="i" class="grid grid-cols-[1fr_1fr_auto] items-end gap-3">
                  <UFormField :label="i === 0 ? 'Days before, at least' : undefined"><UInputNumber v-model="st.minDaysBefore" :min="0" :max="90" class="w-full" /></UFormField>
                  <UFormField :label="i === 0 ? 'Partner keeps (whole %)' : undefined"><UInputNumber v-model="st.partnerKeepsPercent" :min="0" :max="percentLimits('keeps', percents, stepKept(data?.product.partnerCancellation as typeof own.steps | null, st.minDaysBefore))[1]" :step-snapping="false" class="w-full" /></UFormField>
                  <UButton icon="i-lucide-trash-2" color="neutral" variant="ghost" aria-label="Remove step" :disabled="own.steps.length < 2" @click="own.steps.splice(i, 1)" />
                </div>
                <UButton v-if="own.steps.length < 6" size="sm" variant="outline" icon="i-lucide-plus" @click="own.steps.push({ minDaysBefore: 1, partnerKeepsPercent: 50 })">Add a step</UButton>
                <p class="text-sm"><span class="text-muted">Guests see:</span> {{ ownPreview }}</p>
                <p class="text-sm text-muted">Include a step for 0 days. Save to keep the change.</p>
              </template>
            </fieldset>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Schedule</h2>
              <p class="text-sm text-muted">When it runs, in Ghana time. One rule per set of days that share the same start times and places, e.g. Sat and Sun at 10:00 and 14:00. Different times on another day? Add a rule for that day.</p>
            </template>
            <ul class="divide-y divide-default mb-4">
              <li v-for="r in data.rules" :key="r.id" class="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  {{ describeRule(r) }}
                  <span class="text-muted">· from {{ r.validFrom }}{{ r.validTo ? ` to ${r.validTo}` : '' }}</span>
                </span>
                <UButton v-if="canEdit" icon="i-lucide-trash-2" color="neutral" variant="ghost" size="sm" aria-label="Remove rule" @click="removeRule(r.id)" />
              </li>
              <li v-if="!data.rules.length" class="py-2 text-sm text-muted">No rules yet.</li>
            </ul>
            <div v-if="canEdit" class="space-y-3 rounded-md border border-default p-3">
              <div class="flex flex-wrap gap-1">
                <UButton
                  v-for="(d, i) in DAYS"
                  :key="d"
                  size="sm"
                  :variant="rule.days.includes(i) ? 'solid' : 'outline'"
                  :color="rule.days.includes(i) ? 'primary' : 'neutral'"
                  :label="d"
                  @click="toggleDay(i)"
                />
              </div>
              <div class="grid gap-3 grid-cols-2" :class="f.kind === 'stay_night' ? 'sm:grid-cols-5' : 'sm:grid-cols-4'">
                <UFormField label="Start times" hint="e.g. 10:00, 14:00"><UInput v-model="rule.times" class="w-full" /></UFormField>
                <UFormField label="Places" :hint="data.product.fromFleet ? 'Follows the list of cars' : undefined"><UInputNumber v-model="rule.capacity" :min="1" :disabled="data.product.fromFleet" class="w-full" /></UFormField>
                <UFormField v-if="f.kind === 'stay_night'" label="Min nights" hint="Arriving these days; optional"><UInputNumber v-model="rule.minNights" :min="1" :max="30" class="w-full" /></UFormField>
                <UFormField label="From"><UInput v-model="rule.validFrom" type="date" class="w-full" /></UFormField>
                <UFormField label="Until" hint="Optional"><UInput v-model="rule.validTo" type="date" class="w-full" /></UFormField>
              </div>
              <p v-if="ruleClash" class="text-sm text-error" role="status">{{ ruleClash }}</p>
              <UButton size="sm" icon="i-lucide-plus" label="Add rule" :disabled="!rule.days.length || !!ruleClash" @click="addRule" />
            </div>

            <USwitch
              class="mt-4"
              :model-value="!!data.product.showPlaces"
              :disabled="!canEdit"
              label="Show guests how many places each departure has"
              description="Off by default. Guests always see the days and start times."
              @update:model-value="setShowPlaces"
            />

            <h3 class="font-medium mt-6 mb-2">Closed dates and changes</h3>
            <ul class="divide-y divide-default mb-4">
              <li v-for="x in data.exceptions" :key="x.id" class="flex items-center justify-between gap-3 py-2 text-sm">
                <span>{{ x.onDate }} · {{ x.closed ? 'Closed' : `${x.capacity} places` }}<span v-if="x.closedByOrganizationId" class="text-muted"> by {{ data.supplier.name }}</span><span v-if="x.note" class="text-muted"> · {{ x.note }}</span></span>
                <UButton v-if="canEdit" icon="i-lucide-trash-2" color="neutral" variant="ghost" size="sm" :aria-label="x.closedByOrganizationId ? `Open ${x.onDate} again, though ${data.supplier.name} closed it` : 'Remove date'" @click="removeException(x.id)" />
              </li>
              <li v-if="!data.exceptions.length" class="py-2 text-sm text-muted">None.</li>
            </ul>
            <div v-if="canEdit" class="grid gap-3 grid-cols-2 sm:grid-cols-4 items-end rounded-md border border-default p-3">
              <UFormField label="Date"><UInput v-model="exception.onDate" type="date" class="w-full" /></UFormField>
              <UFormField v-if="!data.product.fromFleet" label="Closed"><USwitch v-model="exception.closed" /></UFormField>
              <UFormField v-if="!exception.closed && !data.product.fromFleet" label="Places"><UInputNumber v-model="exception.capacity" :min="0" class="w-full" /></UFormField>
              <UFormField label="Note"><UInput v-model="exception.note" class="w-full" placeholder="Public holiday" /></UFormField>
              <UButton size="sm" icon="i-lucide-plus" label="Save date" class="col-span-2 sm:col-span-1 w-fit" @click="addException" />
            </div>
          </UCard>
        </div>

        <aside class="space-y-4">
          <UCard>
            <template #header>
              <div class="flex items-center justify-between">
                <h2 class="font-semibold">Publishing</h2>
                <UBadge :color="status === 'published' ? 'success' : status === 'draft' ? 'neutral' : 'warning'" variant="subtle">
                  {{ status === 'published' ? 'Published' : status === 'draft' ? 'Draft' : 'Unpublished' }}
                </UBadge>
              </div>
            </template>
            <fieldset :disabled="!canEdit" class="space-y-3">
              <UCheckbox v-model="f.rateInWriting" label="Partner's rate is in writing" />
              <UCheckbox v-model="f.termsOnFile" label="Partner's terms are on file" />
              <UCheckbox v-model="f.needsLicence" label="Water or tour product (needs a licence)" />
              <!-- The partner's checks it needs in date (#136, D166); the partner's page keeps them -->
              <div v-if="data.partnership" class="rounded-md border border-default p-3">
                <p class="text-sm font-medium">Checks this needs</p>
                <p class="mb-2 text-xs text-muted">It can't be published, and comes off sale, while one is missing or has run out. Record them on <NuxtLink :to="`/admin/${slug}/catalogue/partners/${data.partnership.id}#checks`" class="text-primary underline">the partner's page</NuxtLink>.</p>
                <ul class="space-y-1.5">
                  <li v-for="c in data.checks" :key="c.kind" class="flex flex-col gap-1">
                    <UCheckbox :model-value="f.requiredChecks.includes(c.kind)" :label="c.label" @update:model-value="(v: boolean | 'indeterminate') => toggleCheck(c.kind, v === true)" />
                    <UBadge :color="CHECK_COLOR[c.status]" variant="subtle" size="sm" class="ml-6 self-start">{{ CHECK_WORD[c.status] }}<template v-if="c.expiresOn && c.status !== 'missing'"> · {{ c.expiresOn }}</template></UBadge>
                  </li>
                </ul>
              </div>
              <div class="flex items-center justify-between gap-2 text-sm">
                <span>{{ tested ? `Tested in person on ${tested}` : 'Not tested in person yet' }}</span>
                <UButton v-if="canEdit" size="xs" :color="tested ? 'neutral' : 'primary'" variant="outline" :label="tested ? 'Clear' : 'Mark tested today'" @click="save({ tested: !tested })" />
              </div>
            </fieldset>
            <USeparator class="my-4" />
            <ul v-if="blockers.length && status !== 'published'" class="space-y-1 text-sm text-muted mb-3">
              <li v-for="b in blockers" :key="b" class="flex gap-2"><UIcon name="i-lucide-circle-dashed" class="size-4 mt-0.5 shrink-0" />{{ b }}</li>
            </ul>
            <p v-else-if="status !== 'published'" class="text-sm text-success mb-3">Every check passes.</p>
            <div v-if="canEdit" class="flex gap-2">
              <UButton v-if="status !== 'published'" block :loading="saving" :disabled="blockers.length > 0" label="Save and publish" @click="save({ status: 'published' })" />
              <UButton v-else block color="warning" variant="outline" :loading="saving" label="Unpublish" @click="save({ status: 'unpublished' })" />
            </div>
            <p v-if="canEdit && status === 'published' && data?.bookableThemes?.length" class="mt-2 text-sm text-warning">
              In the bundle of {{ data.bookableThemes.map(t => t.name).join(', ') }}, which guests can book. Unpublishing leaves that stop without a price there until it's published again; 82Brands sees it flagged in System → Themes.
            </p>
          </UCard>
        </aside>
      </div>
    </template>
  </UDashboardPanel>
</template>
