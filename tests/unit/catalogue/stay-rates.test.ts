import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { nightGroups, nightRateWords, peakDatesLine, priceVaries, rateRows, stayRatesOf, weekendWords, type StayRates } from '../../../layers/catalogue/shared/utils/stayRates'
import { cleanPeakDates, cleanWeekendNights, stayRatesProblem } from '../../../layers/catalogue/shared/utils/stayRatesCheck'
import { minNightsOn, quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'
import { formatCedis, unitPriceWords } from '../../../layers/catalogue/shared/utils/money'
import { productFaqs } from '../../../layers/catalogue/shared/utils/productFaqs'
import { experienceLd } from '../../../layers/catalogue/shared/utils/geo'
import { guestPricePesewas } from '../../../layers/catalogue/shared/utils/pricing'
import { bookingMarginPesewas } from '../../../layers/booking/shared/utils/platformHome'
import { marginOfBooking } from '../../../layers/booking/shared/utils/codes'
import { nightsNet, owedFor } from '../../../layers/booking/shared/utils/payouts'
import { toPartnerPesewas } from '../../../layers/booking/shared/utils/partnerPortal'

// The brief's rates for F2: net GH₵600, 750 and 950, as guests pay them
const rates: StayRates = { weekendNights: [5, 6], weekendPricePesewas: 88_000, peakPricePesewas: 111_500, peakDates: [{ from: '2027-03-26', to: '2027-03-28', name: 'Easter' }], peakMinNights: null }
const everyDay = [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: 3, validFrom: '2026-01-01', validTo: null }]
const flat = (o: Partial<QuoteStop> = {}): QuoteStop => ({ product: 'f2', label: 'F2', kind: 'stay_night', priceBasis: 'night', guestPricePesewas: 70_400, minGuests: 1, maxGuests: 2, bookingMode: 'instant', rules: everyDay, exceptions: [], rates, ...o })
const quote = (date: string, nights: number, o: Partial<QuoteStop> = {}, guests = 2) => quoteDay([flat(o)], { date, guests, nights, depositPercent: 30, balanceDaysBefore: 7, today: '2027-01-15' })

describe('a stay priced night by night (#209, D313)', () => {
  // 11 March 2027 is a Thursday
  it('one weekday night: the weekday price, nothing else said', () => {
    const l = quote('2027-03-10', 1).lines[0]!
    expect([l.unitPricePesewas, l.amountPesewas, l.nightRates]).toEqual([70_400, 70_400, undefined])
  })
  it('one Friday night: the weekend price a unit', () => {
    const l = quote('2027-03-12', 1).lines[0]!
    expect([l.unitPricePesewas, l.amountPesewas]).toEqual([88_000, 88_000])
    expect(l.nightRates).toEqual([{ rate: 'weekend', nights: 1, unitPricePesewas: 88_000 }])
  })
  it('Sunday night is a weekday night: a night is the day it starts on', () => {
    expect(quote('2027-03-14', 1).lines[0]!.amountPesewas).toBe(70_400)
  })
  it('Thursday to Monday: two weekday and two weekend nights, no single unit price, totals from the sum', () => {
    const q = quote('2027-03-11', 4)
    expect(q.lines[0]).toMatchObject({ units: 4, unitLabel: '1 room × 4 nights', unitPricePesewas: null, amountPesewas: 316_800, note: 'Up to 2 people a room' })
    expect(q.lines[0]!.nightRates).toEqual([{ rate: 'weekday', nights: 2, unitPricePesewas: 70_400 }, { rate: 'weekend', nights: 2, unitPricePesewas: 88_000 }])
    expect([q.totalPesewas, q.depositPesewas, q.perPersonPesewas]).toEqual([316_800, 95_040, 158_400])
  })
  it('peak wins over weekend, on its first and last night and not the night after', () => {
    // Thu 25 weekday, Fri 26 to Sun 28 peak, Mon 29 weekday
    expect(quote('2027-03-25', 5).lines[0]!.nightRates).toEqual([{ rate: 'weekday', nights: 2, unitPricePesewas: 70_400 }, { rate: 'peak', nights: 3, unitPricePesewas: 111_500 }])
  })
  it('counts every room: two rooms for three people pay twice', () => {
    expect(quote('2027-03-11', 2, {}, 3).lines[0]!.amountPesewas).toBe(2 * (70_400 + 88_000))
  })
  it('a rate left out costs the weekday price; peak falls back to the weekend rate', () => {
    expect(quote('2027-03-12', 1, { rates: { ...rates, weekendPricePesewas: null } }).lines[0]!.amountPesewas).toBe(70_400)
    expect(quote('2027-03-26', 1, { rates: { ...rates, peakPricePesewas: null } }).lines[0]!.amountPesewas).toBe(88_000)
    expect(quote('2027-03-28', 1, { rates: { ...rates, peakPricePesewas: null } }).lines[0]!.amountPesewas).toBe(70_400)
  })
  it('weekend nights are the stay\'s own: Thursday to Saturday', () => {
    expect(quote('2027-03-11', 1, { rates: { ...rates, weekendNights: [4, 5, 6] } }).lines[0]!.amountPesewas).toBe(88_000)
  })
  it('a stay from the second day pays for the nights it holds, not the whole trip\'s', () => {
    // Three nights from Thursday, checking in on Friday: Friday and Saturday
    const l = quote('2027-03-11', 3, { day: 1 }).lines[0]!
    expect([l.unitLabel, l.amountPesewas]).toEqual(['1 room × 2 nights', 176_000])
  })
  it('a stop that isn\'t a night never takes night rates', () => {
    const q = quoteDay([flat({ priceBasis: 'per_person', kind: 'meal' })], { date: '2027-03-12', guests: 2, depositPercent: 100 })
    expect(q.lines[0]!.amountPesewas).toBe(140_800)
  })
  it('peak dates may ask for more nights, by name', () => {
    const stop = { rates: { ...rates, peakMinNights: 2 } }
    const short = quote('2027-03-26', 1, stop)
    expect(short.lines[0]).toMatchObject({ availability: 'too_short', minNights: 2, note: 'At least 2 nights for Easter' })
    expect(short.bookable).toBe(false)
    expect(quote('2027-03-26', 2, stop).bookable).toBe(true)
    expect(minNightsOn(flat({ ...stop, minNights: 3 }), '2027-03-26')).toEqual({ nights: 3, byDay: false })
  })
})

describe('what the partner is paid (#209, D124)', () => {
  const unit = { weekday: 60_000, weekend: 75_000, peak: 95_000 }
  const dates = ['2027-03-11', '2027-03-12', '2027-03-13']
  it('is each night\'s own rate; the unit rate is then the average', () => {
    expect(nightsNet(unit, rates, dates, 1)).toEqual({ unitNetPesewas: 70_000, netPesewas: 210_000 })
    expect(nightsNet(unit, rates, dates, 2)).toEqual({ unitNetPesewas: 70_000, netPesewas: 420_000 })
  })
  it('is a plain unit rate when every night is the same', () => {
    expect(nightsNet(unit, rates, ['2027-03-12', '2027-03-13'], 1)).toEqual({ unitNetPesewas: 75_000, netPesewas: null })
    expect(nightsNet(unit, null, dates, 1)).toEqual({ unitNetPesewas: 60_000, netPesewas: null })
  })
  it('has no rate when one it needs is missing, never a wrong one', () => {
    expect(nightsNet({ ...unit, weekend: null }, rates, dates, 1)).toEqual({ unitNetPesewas: null, netPesewas: null })
  })
  it('reaches payouts, the partner\'s page and both margins as the exact total, not units × the average', () => {
    // 100,001 over 3 nights averages 33,333.67: units × the rounded average would be 100,002
    const l = { units: 3, unitNetPesewas: 33_334, netPesewas: 100_001 }
    expect(owedFor('delivered', { ...l, onDate: '2027-03-11' })).toEqual({ amountPesewas: 100_001, keepsPercent: 100 })
    expect(owedFor('late_cancel', { ...l, onDate: '2027-03-11', cancelledOn: '2027-03-02' })).toEqual({ amountPesewas: 50_001, keepsPercent: 50 })
    expect(toPartnerPesewas(l.units, l.unitNetPesewas, l.netPesewas)).toBe(100_001)
    expect(bookingMarginPesewas('confirmed', [{ ...l, supplierOrganizationId: 'p', status: 'held', amountPesewas: 150_000 }])).toBe(49_999)
    expect(marginOfBooking([{ ...l, status: 'held', amountPesewas: 150_000 }], 0, 0).partnersPesewas).toBe(100_001)
  })
})

describe('what guests read', () => {
  it('says "from" only when nights differ', () => {
    expect(unitPriceWords({ guestPricePesewas: 70_400, priceBasis: 'night', priceFrom: true })).toBe('from GH₵704 a night')
    expect(unitPriceWords({ guestPricePesewas: 41_100, priceBasis: 'per_person' })).toBe('GH₵411 a person')
    expect(unitPriceWords({ guestPricePesewas: null, priceBasis: 'night', priceFrom: true })).toBeNull()
  })
  it('stops saying "from" when a peak-only stay\'s dates have passed', () => {
    const p = { weekendGuestPricePesewas: null, peakGuestPricePesewas: 111_500, peakDates: [{ from: '2027-03-26', to: '2027-03-28', name: 'Easter' }] }
    expect(priceVaries(p, '2027-03-28')).toBe(true)
    expect(priceVaries(p, '2027-03-29')).toBe(false)
    expect(priceVaries({ ...p, weekendGuestPricePesewas: 88_000 }, '2027-03-29')).toBe(true)
    expect(priceVaries({ weekendGuestPricePesewas: null, peakGuestPricePesewas: null, peakDates: [] })).toBe(false)
    expect(priceVaries({ tripPriced: true })).toBe(true)
  })
  it('words the nights', () => {
    expect(nightRateWords(nightGroups(70_400, rates, ['2027-03-11', '2027-03-12', '2027-03-13']), formatCedis)).toBe('1 weekday night × GH₵704 + 2 weekend nights × GH₵880')
    expect(nightRateWords(nightGroups(70_400, rates, ['2027-03-10']), formatCedis)).toBeNull()
    expect(weekendWords([0, 5, 6])).toBe('Friday, Saturday and Sunday nights')
  })
  it('lists the rates, without peak dates that have passed', () => {
    expect(rateRows(70_400, rates, '2027-03-01').map(r => [r.rate, r.when, r.pricePesewas])).toEqual([['weekday', 'Other nights', 70_400], ['weekend', 'Friday and Saturday nights', 88_000], ['peak', 'Peak dates', 111_500]])
    expect(rateRows(70_400, rates, '2027-03-29').map(r => r.rate)).toEqual(['weekday', 'weekend'])
    expect(rateRows(70_400, null, '2027-03-01')).toEqual([])
  })
  const page = { slug: 'f2', kind: 'stay_night', name: 'F2', description: null, partnerName: 'Senchi Retreat', partnerSlug: 'senchi', guestPricePesewas: 70_400, priceFrom: true, rates, priceBasis: 'night', durationMinutes: null, minGuests: 1, maxGuests: 2, minNights: 1, included: [], excluded: [], meetingPoint: null, bookingMode: 'instant', ownTerms: null, schedule: null }
  it('answers "How much is it?" with every rate the page lists', () => {
    expect(productFaqs(page, '82Brands', '2027-03-01').find(f => f.q === 'How much is it?')!.a)
      .toBe(`From GH₵704 a night. Friday and Saturday nights are GH₵880. Peak dates are GH₵1,115 (${peakDatesLine(rates.peakDates[0]!)}).`)
  })
  it('gives search engines the lowest and highest price, and a plain offer for one price', () => {
    const site = { origin: 'https://x.example', appName: 'X', bookingOpen: true, bookingOpensText: '', sellerName: '' }
    const future = { ...rates, peakDates: [{ from: '2099-04-10', to: '2099-04-12', name: 'Easter' }] }
    expect((experienceLd(site, { ...page, rates: future })[0] as { offers: unknown }).offers).toMatchObject({ '@type': 'AggregateOffer', 'lowPrice': '704.00', 'highPrice': '1115.00', 'priceCurrency': 'GHS' })
    expect((experienceLd(site, { ...page, rates: null })[0] as { offers: unknown }).offers).toMatchObject({ '@type': 'Offer', 'price': '704.00' })
    // A ride priced by the trip (#1121): the least one costs, and never as the price of any
    const ride = (experienceLd(site, { ...page, kind: 'transfer', priceBasis: 'car', rates: null })[0] as { offers: Record<string, unknown> }).offers
    expect(ride).toMatchObject({ '@type': 'AggregateOffer', 'lowPrice': '704.00' })
    expect([ride.price, ride.highPrice, ride.priceSpecification]).toEqual([undefined, undefined, undefined])
  })
})

describe('the settings, checked', () => {
  it('peak dates: real, named, in order, never overlapping; sorted', () => {
    expect(cleanPeakDates([{ from: '2027-12-15', to: '2028-01-05', name: ' Christmas ' }, { from: '2027-03-26', to: '2027-03-28', name: 'Easter' }])).toEqual({ dates: [{ from: '2027-03-26', to: '2027-03-28', name: 'Easter' }, { from: '2027-12-15', to: '2028-01-05', name: 'Christmas' }] })
    for (const bad of [[{ from: '2027-02-30', to: '2027-03-01', name: 'No such day' }], [{ from: '2027-03-28', to: '2027-03-26', name: 'Backwards' }], [{ from: '2027-03-26', to: '2027-03-28', name: '' }], [{ from: '2027-03-26', to: '2027-03-28', name: 'One' }, { from: '2027-03-28', to: '2027-03-30', name: 'Two' }], 'soon']) {
      expect(cleanPeakDates(bad), JSON.stringify(bad)).toHaveProperty('error')
    }
  })
  it('weekend nights: one to six, each a day', () => {
    expect(cleanWeekendNights([6, 5, 5])).toEqual({ nights: [5, 6] })
    for (const bad of [[], [7], [1.5], [0, 1, 2, 3, 4, 5, 6], null]) expect(cleanWeekendNights(bad)).toHaveProperty('error')
  })
  it('a weekend or peak price below the weekday price is refused, so "from" stays true', () => {
    expect(stayRatesProblem({ weekday: 70_400, weekend: 88_000, peak: 111_500, peakDates: rates.peakDates })).toBeNull()
    expect(stayRatesProblem({ weekday: 70_400, weekend: 60_000, peak: null, peakDates: [] })).toMatch(/below the weekday/)
    expect(stayRatesProblem({ weekday: 70_400, weekend: 88_000, peak: 80_000, peakDates: rates.peakDates })).toMatch(/below/)
    expect(stayRatesProblem({ weekday: 70_400, weekend: null, peak: 111_500, peakDates: [] })).toMatch(/dates/)
    expect(stayRatesProblem({ weekday: null, weekend: 88_000, peak: null, peakDates: [] })).toMatch(/weekday rate first/)
  })
  it('a product with one price, or not sold by the night, has no rates', () => {
    const p = { priceBasis: 'night', weekendNights: [5, 6], weekendGuestPricePesewas: null, peakGuestPricePesewas: null, peakDates: [], peakMinNights: null }
    expect(stayRatesOf(p)).toBeNull()
    expect(stayRatesOf({ ...p, priceBasis: 'group', weekendGuestPricePesewas: 88_000 })).toBeNull()
    expect(stayRatesOf({ ...p, weekendGuestPricePesewas: 88_000 })).toMatchObject({ weekendPricePesewas: 88_000 })
  })
})

describe('the flats\' seeded rates (#209)', () => {
  const units = JSON.parse(readFileSync(join(__dirname, '../../../seeds/test-stays.json'), 'utf8')).hostUnits as Array<{ slug: string, markupPercent: number, guestPricePesewas: number, rates?: { weekendRatePesewas: number, weekendGuestPricePesewas: number, peakRatePesewas: number, peakGuestPricePesewas: number, peakDates: unknown, weekendNights: unknown } }>
  it('are the brief\'s for F2 and F3, priced by the engine, and pass the back office\'s checks', () => {
    const priced = (net: number, markupPercent: number) => guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: net, publicPricePesewas: null, markupPercent })
    for (const slug of ['senchi-f2', 'senchi-f3']) {
      const u = units.find(x => x.slug === slug)!
      expect([u.rates!.weekendRatePesewas, u.rates!.peakRatePesewas]).toEqual([75_000, 95_000])
    }
    for (const u of units.filter(x => x.rates)) {
      const r = u.rates!
      expect([r.weekendGuestPricePesewas, r.peakGuestPricePesewas]).toEqual([priced(r.weekendRatePesewas, u.markupPercent), priced(r.peakRatePesewas, u.markupPercent)])
      const dates = cleanPeakDates(r.peakDates)
      expect(dates).toEqual({ dates: r.peakDates })
      expect(cleanWeekendNights(r.weekendNights)).toEqual({ nights: r.weekendNights })
      expect(stayRatesProblem({ weekday: u.guestPricePesewas, weekend: r.weekendGuestPricePesewas, peak: r.peakGuestPricePesewas, peakDates: (dates as { dates: [] }).dates })).toBeNull()
    }
  })
})
