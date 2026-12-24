/**
 * The ten worked examples Josh checks by hand (#32): the seed products'
 * net rates through the pricing engine (15% markup, grossed up for
 * Paystack's 1.95%, up to the cedi), then the quote engine with each
 * occasion's policy from seeds/policy-presets.json. If one of these changes,
 * the "Senchi quote worked examples" doc must change with it, and Josh
 * checks it again. Expected numbers are in pesewas.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { guestPricePesewas } from '../../../layers/catalogue/shared/utils/pricing'
import { quoteDay, type QuoteInput, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'

const root = resolve(__dirname, '../../..')
const partners = JSON.parse(readFileSync(`${root}/seeds/partners.json`, 'utf8'))
const units = JSON.parse(readFileSync(`${root}/seeds/test-stays.json`, 'utf8')).hostUnits
const presets = JSON.parse(readFileSync(`${root}/seeds/policy-presets.json`, 'utf8'))
const policyList: Array<{ slug: string, depositPercent: number, balanceDaysBefore: number | null }> = Array.isArray(presets) ? presets : presets.presets
const policy = (slug: string) => policyList.find(p => p.slug === slug)!

const everyDay = [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: 1, validFrom: '2026-01-01', validTo: null }]
function product(slug: string): QuoteStop {
  const p = partners.partners.flatMap((x: { products: unknown[] }) => x.products).find((x: { key: string }) => x.key === slug)
  if (p) {
    return { product: slug, label: p.name, priceBasis: p.priceBasis, guestPricePesewas: guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: p.netRatePesewas, publicPricePesewas: null, markupPercent: 15 }), minGuests: 1, maxGuests: p.maxGuests ?? null, bookingMode: p.bookingMode, rules: [], exceptions: [] }
  }
  const u = units.find((x: { slug: string }) => x.slug === slug)
  return { product: slug, label: u.name, priceBasis: 'night', guestPricePesewas: guestPricePesewas({ rateBasis: 'net_rate', netRatePesewas: u.netRatePesewas, publicPricePesewas: null, markupPercent: u.markupPercent }), minGuests: 1, maxGuests: u.maxGuests, bookingMode: u.bookingMode, rules: everyDay, exceptions: [],
    rates: u.rates ? { weekendNights: u.rates.weekendNights, weekendPricePesewas: u.rates.weekendGuestPricePesewas, peakPricePesewas: u.rates.peakGuestPricePesewas, peakDates: u.rates.peakDates, peakMinNights: null } : null }
}
const SAT = '2027-03-13'
const quote = (stops: QuoteStop[], o: Omit<QuoteInput, 'depositPercent' | 'balanceDaysBefore'> & { policy: string }) => {
  const p = policy(o.policy)
  return quoteDay(stops, { ...o, depositPercent: p.depositPercent, balanceDaysBefore: p.balanceDaysBefore })
}
const summary = (q: ReturnType<typeof quoteDay>) => ({
  lines: q.lines.map(l => `${l.label}: ${l.unitLabel} × ${l.unitPricePesewas} = ${l.amountPesewas}`),
  total: q.totalPesewas,
  perPerson: q.perPersonPesewas,
  deposit: q.depositPesewas,
  balance: q.balancePesewas,
  due: q.balanceDueDate
})

describe('guest unit prices from the seed net rates', () => {
  it('cruise, lunches, dinner and the Senchi flats', () => {
    expect(['dodi-island-cruise', 'afrikiko-riverside-lunch', 'afrikiko-celebration-lunch', 'afrikiko-riverside-dinner', 'senchi-f1', 'senchi-f2'].map(s => product(s).guestPricePesewas))
      .toEqual([41100, 41100, 52800, 58700, 187700, 70400])
  })
})

describe('the ten worked examples (#32)', () => {
  it('1. Lake day-out, cruise and riverside lunch, 2 people: day trip, all at booking', () => {
    expect(summary(quote([product('dodi-island-cruise'), product('afrikiko-riverside-lunch')], { date: SAT, guests: 2, policy: 'day-trip', today: '2027-01-15' }))).toEqual({
      lines: ['Island cruise on the Volta: 2 people × 41100 = 82200', 'Riverside lunch: 2 people × 41100 = 82200'], total: 164400, perPerson: 82200, deposit: 164400, balance: 0, due: null
    })
  })
  it('2. The same day for 7', () => {
    expect(summary(quote([product('dodi-island-cruise'), product('afrikiko-riverside-lunch')], { date: SAT, guests: 7, policy: 'day-trip', today: '2027-01-15' }))).toEqual({
      lines: ['Island cruise on the Volta: 7 people × 41100 = 287700', 'Riverside lunch: 7 people × 41100 = 287700'], total: 575400, perPerson: 82200, deposit: 575400, balance: 0, due: null
    })
  })
  it('3. Graduation, cruise and celebration lunch, 10 people', () => {
    expect(summary(quote([product('dodi-island-cruise'), product('afrikiko-celebration-lunch')], { date: SAT, guests: 10, policy: 'day-trip', today: '2027-01-15' }))).toEqual({
      lines: ['Island cruise on the Volta: 10 people × 41100 = 411000', 'Celebratory riverside lunch: 10 people × 52800 = 528000'], total: 939000, perPerson: 93900, deposit: 939000, balance: 0, due: null
    })
  })
  it('4. Romantic weekend, dinner and cruise for 2, booked two months ahead: 30% now, the rest 7 days before', () => {
    expect(summary(quote([product('afrikiko-riverside-dinner'), product('dodi-island-cruise')], { date: SAT, guests: 2, policy: 'standard', today: '2027-01-15' }))).toEqual({
      lines: ['Riverside dinner: 2 people × 58700 = 117400', 'Island cruise on the Volta: 2 people × 41100 = 82200'], total: 199600, perPerson: 99800, deposit: 59880, balance: 139720, due: '2027-03-06'
    })
  })
  it('5. The same, booked the day before the balance would be due: still a deposit', () => {
    expect(summary(quote([product('afrikiko-riverside-dinner'), product('dodi-island-cruise')], { date: SAT, guests: 2, policy: 'standard', today: '2027-03-05' }))).toMatchObject({ total: 199600, deposit: 59880, balance: 139720, due: '2027-03-06' })
  })
  it('6. The same, booked 5 days before: inside the balance window, all at booking (D57)', () => {
    expect(summary(quote([product('afrikiko-riverside-dinner'), product('dodi-island-cruise')], { date: SAT, guests: 2, policy: 'standard', today: '2027-03-08' }))).toMatchObject({ total: 199600, deposit: 199600, balance: 0, due: null })
  })
  it('7. Team day-out, cruise for 12: 50% now, the rest 7 days before', () => {
    expect(summary(quote([product('dodi-island-cruise')], { date: SAT, guests: 12, policy: 'team-quote', today: '2027-01-15' }))).toEqual({
      lines: ['Island cruise on the Volta: 12 people × 41100 = 493200'], total: 493200, perPerson: 41100, deposit: 246600, balance: 246600, due: '2027-03-06'
    })
  })
  it('8. A stay by the Volta, F2 for 2, 2 nights from Friday, both weekend nights (#209): 30% now', () => {
    expect(summary(quote([product('senchi-f2')], { date: '2027-03-12', guests: 2, nights: 2, policy: 'standard', today: '2027-01-15' }))).toEqual({
      lines: ['F2, a flat for two: 1 room × 2 nights × 88000 = 176000'], total: 176000, perPerson: 88000, deposit: 52800, balance: 123200, due: '2027-03-05'
    })
  })
  it('9. F1 and F2 put together for 10, 1 night, with dinner for everyone', () => {
    expect(summary(quote([{ ...product('senchi-f1'), guests: 8 }, { ...product('senchi-f2'), guests: 2 }, product('afrikiko-riverside-dinner')], { date: SAT, guests: 10, nights: 1, policy: 'standard', today: '2027-01-15' }))).toEqual({
      lines: ['F1, the big flat: 1 room × 1 night × 187700 = 187700', 'F2, a flat for two: 1 room × 1 night × 88000 = 88000', 'Riverside dinner: 10 people × 58700 = 587000'], total: 862700, perPerson: 86270, deposit: 258810, balance: 603890, due: '2027-03-06'
    })
  })
  it('10. Funeral weekend, F1 for 8, 2 nights from Friday, booked the Tuesday before: the balance is due Wednesday, so 50% now', () => {
    expect(summary(quote([{ ...product('senchi-f1'), guests: 8 }], { date: '2027-03-12', guests: 8, nights: 2, policy: 'group-stay', today: '2027-03-09' }))).toEqual({
      lines: ['F1, the big flat: 1 room × 2 nights × 187700 = 375400'], total: 375400, perPerson: 46925, deposit: 187700, balance: 187700, due: '2027-03-10'
    })
  })
})
