/**
 * What each night and each range costs across the stays given (#827, D352):
 * the prices in the When and who sheet. Every amount and every free night is
 * the quote engine's (`quoteDay()`, D39); this only picks the lowest. Pure
 * and unit-tested (tests/unit/catalogue/stay-offers.test.ts).
 */
import { addDaysIso, minNightsOn, quoteDay, type QuoteLine, type QuoteStop } from './quote'
import type { NightOffer, NoNight, RangeOffer, StayRange } from './stayNights'
import { nightRateOn, peakOn } from './stayRates'

const open = (l: Pick<QuoteLine, 'availability'>) => l.availability === 'open' || l.availability === 'on_request'
const line = (stop: QuoteStop, r: StayRange, guests: number) => quoteDay([stop], { date: r.date, guests, nights: r.nights, depositPercent: 100 }).lines[0]!
/** The lowest price first; a price to confirm after every price known */
const byPrice = (a: { l: QuoteLine }, b: { l: QuoteLine }) => (a.l.amountPesewas ?? Infinity) - (b.l.amountPesewas ?? Infinity)

/** The stop with no fewest nights: whether a night is free doesn't depend on how long the stay is */
const anyLength = (s: QuoteStop): QuoteStop => ({ ...s, minNights: 1, rules: s.rules.map(r => ({ ...r, minNights: null })), rates: s.rates ? { ...s.rates, peakMinNights: null } : s.rates })

/** All its rooms together sleep fewer than the group, whatever the date (#210) */
const small = (s: QuoteStop, guests: number) => !!s.maxGuests && !!s.rules.length && s.maxGuests * Math.max(...s.rules.map(r => r.capacityPerSlot)) < guests

/** `none`: why there is no stay to look at, when it isn't that nothing is on sale (they are all for adults only, #866) */
function whyNot(stops: QuoteStop[], lines: QuoteLine[], guests: number, none?: 'adults'): NoNight {
  if (!stops.length) return none ?? 'closed'
  const fits = lines.filter((_, i) => !small(stops[i]!, guests))
  return !fits.length ? 'small' : fits.some(l => l.availability === 'full') ? 'taken' : 'closed'
}

/** Each night from `from` to `to`, both included */
export function nightOffers(stops: QuoteStop[], o: { from: string, to: string, guests: number, none?: 'adults' }): NightOffer[] {
  const bare = stops.map(anyLength)
  const out: NightOffer[] = []
  for (let date = o.from; date <= o.to; date = addDaysIso(date, 1)) {
    const lines = bare.map(s => line(s, { date, nights: 1 }, o.guests))
    const free = lines.map((l, i) => ({ l, s: stops[i]! })).filter(x => open(x.l)).sort(byPrice)
    if (!free.length) {
      out.push({ date, free: false, pricePesewas: null, why: whyNot(bare, lines, o.guests, o.none), minNights: 1 })
      continue
    }
    const { l, s } = free[0]!
    // With several stays the calendar only holds a guest to what every free one asks
    const min = free.map(x => minNightsOn(x.s, date)).sort((a, b) => a.nights - b.nights)[0]!
    const r = s.rates
    const peak = r && nightRateOn({ weekendNights: r.weekendNights, peakDates: r.peakDates, weekend: r.weekendPricePesewas != null, peak: r.peakPricePesewas != null }, date) === 'peak' ? peakOn(r, date)!.name : undefined
    out.push({ date, free: true, pricePesewas: l.amountPesewas, minNights: min.nights, ...(min.peak ? { peakMin: min.peak } : {}), ...(peak ? { peak } : {}) })
  }
  return out
}

/** One range: the lowest price on a single stay that is free every night of it */
export function rangeOffer(stops: QuoteStop[], r: StayRange, guests: number, none?: 'adults'): RangeOffer {
  const lines = stops.map(s => line(s, r, guests))
  const free = lines.map((l, i) => ({ l, s: stops[i]! })).filter(x => open(x.l)).sort(byPrice)
  if (!free.length) {
    const short = lines.filter(l => l.availability === 'too_short' && l.minNights)
    if (short.length) return { ...r, pricePesewas: null, free: false, why: 'too_short', minNights: Math.min(...short.map(l => l.minNights!)) }
    return { ...r, pricePesewas: null, free: false, why: whyNot(stops, lines, guests, none) }
  }
  const { l, s } = free[0]!
  const rooms = s.maxGuests ? Math.ceil(guests / s.maxGuests) : 1
  return { ...r, pricePesewas: l.amountPesewas, free: true, ...(rooms > 1 ? { rooms, sleeps: rooms * s.maxGuests! } : {}) }
}
