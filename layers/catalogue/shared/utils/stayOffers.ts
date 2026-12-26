/**
 * What each night and each range costs across the stays given (#827, D352):
 * the prices in the When and who sheet. Every amount and every free night is
 * the quote engine's (`quoteDay()`, D39); this only picks the lowest. Pure
 * and unit-tested (tests/unit/catalogue/stay-offers.test.ts).
 */
import { addDaysIso, minNightsOn, quoteDay, roomsFree, type QuoteLine, type QuoteStop } from './quote'
import type { NightOffer, NoNight, RangeOffer, StayRange } from './stayNights'
import { nightGroups, nightRateOn, nightsTotal, peakOn } from './stayRates'
import { suggestStays } from './staySuggest'

const open = (l: Pick<QuoteLine, 'availability'>) => l.availability === 'open' || l.availability === 'on_request'
const line = (stop: QuoteStop, r: StayRange, guests: number) => quoteDay([stop], { date: r.date, guests, nights: r.nights, depositPercent: 100 }).lines[0]!
/** The lowest price first; a price to confirm after every price known */
const byPrice = (a: { l: QuoteLine }, b: { l: QuoteLine }) => (a.l.amountPesewas ?? Infinity) - (b.l.amountPesewas ?? Infinity)

/** The stop with no fewest nights: whether a night is free doesn't depend on how long the stay is */
const anyLength = (s: QuoteStop): QuoteStop => ({ ...s, minNights: 1, rules: s.rules.map(r => ({ ...r, minNights: null })), rates: s.rates ? { ...s.rates, peakMinNights: null } : s.rates })

/** What putting rooms together needs beside the stop (#867): its place's key, and the stay it is part of (#274) */
export interface StayPlace { together: string | null, partOf: string | null }
export type StayPlaces = Map<string, StayPlace>
/** What the same rooms, as free and at the same price, came to before: a calendar asks the same thing on most of its nights */
export type TriedSets = Map<string, Together | null>
/** Rooms of one place that sleep the group between them, at the quote engine's price */
export interface Together { picks: Array<{ stop: QuoteStop, rooms: number, guests: number }>, pricePesewas: number, sleeps: number }

/**
 * The cheapest rooms of one place put together that sleep the group on every
 * night of the range (#867, D376), or null: the pairs (and threes) the
 * planner's suggestions make, by the same rules (`suggestStays()`, #207), a
 * whole never with one of its own parts. Each room is priced for its share
 * of the group by the quote engine, as booking them would be.
 */
export function cheapestTogether(stops: QuoteStop[], places: StayPlaces, r: StayRange, guests: number, tried?: TriedSets): Together | null {
  const units = stops.filter(s => places.get(s.product)?.together && s.maxGuests && s.guestPricePesewas != null)
  if (units.length < 2) return null
  const dates = Array.from({ length: r.nights }, (_, n) => addDaysIso(r.date, n))
  const candidates = units.map(s => ({
    slug: s.product, name: s.label, partOf: places.get(s.product)!.partOf, sleeps: s.maxGuests!, roomsFree: roomsFree(s, r.date, r.nights),
    pricePesewas: Math.round(nightsTotal(nightGroups(s.guestPricePesewas!, s.rates, dates)) / dates.length),
    onRequest: s.bookingMode !== 'instant', own: true, fit: { together: places.get(s.product)!.together }, minNights: minNightsOn(s, r.date).nights
  }))
  // Not enough beds free at any one place: nothing to try
  const beds = new Map<string, number>()
  for (const c of candidates) if (c.minNights <= r.nights) beds.set(c.fit.together!, (beds.get(c.fit.together!) ?? 0) + c.sleeps * Math.min(c.roomsFree, guests))
  if (!candidates.length || Math.max(...beds.values(), 0) < guests) return null
  const key = tried ? JSON.stringify([guests, r.nights, candidates.map((c, i) => [c.slug, c.roomsFree, nightsTotal(nightGroups(units[i]!.guestPricePesewas!, units[i]!.rates, dates)), c.minNights])]) : ''
  if (tried?.has(key)) return tried.get(key)!
  const priced = suggestStays(candidates, { occasion: null, guests, nights: r.nights }, Infinity)
    .filter(o => o.picks.length > 1)
    .sort((a, b) => a.estimatePesewas - b.estimatePesewas)
    // The estimate is the price but for its rounding: the cheapest few settle it
    .slice(0, 4)
    .flatMap((o) => {
      const picks = o.picks.map(p => ({ stop: units.find(s => s.product === p.slug)!, rooms: p.rooms, guests: p.guests }))
      const q = quoteDay(picks.map(p => ({ ...p.stop, guests: p.guests })), { date: r.date, guests, nights: r.nights, depositPercent: 100 })
      return q.bookable && q.totalPesewas != null ? [{ picks, pricePesewas: q.totalPesewas, sleeps: o.sleeps }] : []
    })
  const best = priced.sort((a, b) => a.pricePesewas - b.pricePesewas)[0] ?? null
  tried?.set(key, best)
  return best
}

/** The fewest nights any rooms put together take from this arrival day (#867), or null when none sleep the group on these nights */
function fewestTogether(stops: QuoteStop[], places: StayPlaces, r: StayRange, guests: number, tried?: TriedSets): number | null {
  const min = (s: QuoteStop) => minNightsOn(s, r.date).nights
  for (const m of [...new Set(stops.map(min))].sort((a, b) => a - b)) {
    if (cheapestTogether(stops.filter(s => min(s) <= m).map(anyLength), places, r, guests, tried)) return m
  }
  return null
}
const none: StayPlaces = new Map()

/** All its rooms together sleep fewer than the group, whatever the date (#210) */
const small = (s: QuoteStop, guests: number) => !!s.maxGuests && !!s.rules.length && s.maxGuests * Math.max(...s.rules.map(r => r.capacityPerSlot)) < guests

/** `none`: why there is no stay to look at, when it isn't that nothing is on sale (they are all for adults only, #866) */
function whyNot(stops: QuoteStop[], lines: QuoteLine[], guests: number, none?: 'adults'): NoNight {
  if (!stops.length) return none ?? 'closed'
  const fits = lines.filter((_, i) => !small(stops[i]!, guests))
  return !fits.length ? 'small' : fits.some(l => l.availability === 'full') ? 'taken' : 'closed'
}

/** The peak dates a night takes the peak price for */
function peakName(s: QuoteStop, date: string): string | undefined {
  const r = s.rates
  return r && nightRateOn({ weekendNights: r.weekendNights, peakDates: r.peakDates, weekend: r.weekendPricePesewas != null, peak: r.peakPricePesewas != null }, date) === 'peak' ? peakOn(r, date)!.name : undefined
}

/** A stop open every day with nothing sold: what it could sleep, whatever the date */
const anyDay = (s: QuoteStop): QuoteStop => ({ ...anyLength(s), taken: undefined, exceptions: [], rules: s.rules.map(r => ({ ...r, minNights: null, daysOfWeek: [0, 1, 2, 3, 4, 5, 6], validFrom: '0000-01-01', validTo: null })) })

/**
 * Why nothing is free, counting rooms put together: "taken" when what's sold is all that stops them,
 * "closed" when a room of theirs isn't open, "too small" only when even all of them are
 */
function togetherWhy(stops: QuoteStop[], lines: QuoteLine[], r: StayRange, guests: number, places: StayPlaces = none, no?: 'adults', tried?: TriedSets): NoNight {
  const why = whyNot(stops, lines, guests, no)
  if (why !== 'small' && why !== 'closed') return why
  if (cheapestTogether(stops.map(s => ({ ...anyLength(s), taken: undefined })), places, r, guests, tried)) return 'taken'
  return why === 'small' && cheapestTogether(stops.map(anyDay), places, r, guests, tried) ? 'closed' : why
}

/** Each night from `from` to `to`, both included */
export function nightOffers(stops: QuoteStop[], o: { from: string, to: string, guests: number, none?: 'adults', places?: StayPlaces, tried?: TriedSets }): NightOffer[] {
  const { places = none, tried = new Map() } = o
  const bare = stops.map(anyLength)
  const out: NightOffer[] = []
  /** The fewest nights so far, or fewer that some rooms put together take: a range that long has a price */
  const fewer = (min: { nights: number, peak?: string }, date: string) => {
    const t = min.nights > 1 ? fewestTogether(stops, places, { date, nights: 1 }, o.guests, tried) : null
    return t != null && t < min.nights ? { nights: t, peak: undefined } : min
  }
  for (let date = o.from; date <= o.to; date = addDaysIso(date, 1)) {
    const lines = bare.map(s => line(s, { date, nights: 1 }, o.guests))
    const free = lines.map((l, i) => ({ l, s: stops[i]! })).filter(x => open(x.l)).sort(byPrice)
    if (!free.length) {
      // No one stay fits: rooms of one place put together, as the suggestions do (#867)
      const t = cheapestTogether(bare, places, { date, nights: 1 }, o.guests, tried)
      if (t) {
        const own = t.picks.map(p => stops.find(s => s.product === p.stop.product)!)
        const min = fewer(own.map(s => minNightsOn(s, date)).sort((a, b) => b.nights - a.nights)[0]!, date)
        const peak = own.map(s => peakName(s, date)).find(Boolean)
        out.push({ date, free: true, pricePesewas: t.pricePesewas, minNights: min.nights, ...(min.peak ? { peakMin: min.peak } : {}), ...(peak ? { peak } : {}) })
        continue
      }
      out.push({ date, free: false, pricePesewas: null, why: togetherWhy(bare, lines, { date, nights: 1 }, o.guests, places, o.none, tried), minNights: 1 })
      continue
    }
    const { l, s } = free[0]!
    // With several stays, and rooms put together, the calendar only holds a guest to what every free one asks
    const min = fewer(free.map(x => minNightsOn(x.s, date)).sort((a, b) => a.nights - b.nights)[0]!, date)
    const peak = peakName(s, date)
    out.push({ date, free: true, pricePesewas: l.amountPesewas, minNights: min.nights, ...(min.peak ? { peakMin: min.peak } : {}), ...(peak ? { peak } : {}) })
  }
  return out
}

/**
 * One range: the lowest price on a single stay that is free every night of it; when no one stay
 * fits the group, on rooms of one place put together, and which (#867, D376)
 */
export function rangeOffer(stops: QuoteStop[], r: StayRange, guests: number, o: { none?: 'adults', places?: StayPlaces, tried?: TriedSets } = {}): RangeOffer {
  const lines = stops.map(s => line(s, r, guests))
  const free = lines.map((l, i) => ({ l, s: stops[i]! })).filter(x => open(x.l)).sort(byPrice)
  if (!free.length) {
    const places = o.places ?? none
    const t = cheapestTogether(stops, places, r, guests, o.tried)
    if (t) return { ...r, pricePesewas: t.pricePesewas, free: true, rooms: t.picks.reduce((n, p) => n + p.rooms, 0), sleeps: t.sleeps, together: t.picks.map(p => ({ slug: p.stop.product, name: p.stop.label, rooms: p.rooms })), ...(t.picks.some(p => p.stop.bookingMode !== 'instant') ? { onRequest: true as const } : {}) }
    const short = lines.filter(l => l.availability === 'too_short' && l.minNights)
    // Or together they would fit, but one takes more nights than these
    const longer = fewestTogether(stops, places, r, guests, o.tried)
    const nights = [...short.map(l => l.minNights!), ...(longer ? [longer] : [])]
    if (nights.length) return { ...r, pricePesewas: null, free: false, why: 'too_short', minNights: Math.min(...nights) }
    return { ...r, pricePesewas: null, free: false, why: togetherWhy(stops, lines, r, guests, places, o.none, o.tried) }
  }
  const { l, s } = free[0]!
  const rooms = s.maxGuests ? Math.ceil(guests / s.maxGuests) : 1
  return { ...r, pricePesewas: l.amountPesewas, free: true, ...(rooms > 1 ? { rooms, sleeps: rooms * s.maxGuests! } : {}) }
}
