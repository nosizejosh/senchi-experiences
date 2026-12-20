/**
 * The launch cancellation terms, Paystack's fee and the largest transfer as
 * settings (#659, D267, D272).
 */
import { describe, expect, it } from 'vitest'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { beatsPartner, feeInMonth, feeRate, LAUNCH_TERMS_DEFAULTS, LAUNCH_TERMS_RULES, launchTermsOf, PAYSTACK_DEFAULTS, PAYSTACK_RULES } from '../../../layers/booking/shared/utils/termsFeesRules'
import { LAUNCH_TERMS, termsLine } from '../../../layers/catalogue/shared/utils/cancellation'
import { guestPricePesewas, marginParts, PAYSTACK_FEE_GH } from '../../../layers/catalogue/shared/utils/pricing'
import { planCancel } from '../../../layers/booking/shared/utils/cancel'
import { droppedRefund } from '../../../layers/booking/shared/utils/weatherChange'
import { bookingTermsVersion, BOOKING_DEFAULTS } from '../../../layers/booking/shared/utils/bookingRules'
import { PARTNER_ANSWER_DEFAULTS } from '../../../layers/booking/shared/utils/partnerAnswerRules'
import { BOOKING_TERMS_VERSION } from '../../../layers/themes/shared/utils/wording'
import { fillHelpFacts, setHelpFacts } from '../../../layers/manual/server/lib/guestHelp'
import { floorPrice, keptAt } from '../../../layers/booking/shared/utils/corporate'
import { totalsRows } from '../../../layers/booking/shared/utils/totals'
import { marginOfBooking } from '../../../layers/booking/shared/utils/codes'

const L = LAUNCH_TERMS_DEFAULTS

describe('the launch terms (#659)', () => {
  it('default to D9\'s, as built', () => {
    expect(launchTermsOf(L)).toEqual(LAUNCH_TERMS)
    expect(checkRules(LAUNCH_TERMS_RULES, L)).toEqual({ settings: L })
  })
  it('never give back more than partners\' default terms let us recover (D9)', () => {
    expect(beatsPartner(L)).toBeNull()
    // Half back from 5 days: the partner keeps everything under 7
    expect(checkRules(LAUNCH_TERMS_RULES, { ...L, secondDays: 5 })).toEqual({ error: '5 days before, these give back more than partners\' default terms let us recover (D9).' })
    // A full refund from 10 days: the partner keeps half from 7 to 13
    expect(checkRules(LAUNCH_TERMS_RULES, { ...L, firstDays: 10 })).toHaveProperty('error')
    // Stricter is fine: a full refund only 21 days out, a quarter from 10
    expect(checkRules(LAUNCH_TERMS_RULES, { firstDays: 21, firstPercent: 100, secondDays: 10, secondPercent: 25 })).toHaveProperty('settings')
  })
  it('say each step once, whatever the settings allow', () => {
    expect(termsLine(launchTermsOf({ firstDays: 21, firstPercent: 100, secondDays: 7, secondPercent: 0 }))).toBe('Cancel 21 or more days before for a full refund, and no refund within 21 days.')
    expect(launchTermsOf({ firstDays: 14, firstPercent: 100, secondDays: 0, secondPercent: 0 })).toEqual([{ minDaysBefore: 14, refundPercent: 100 }, { minDaysBefore: 0, refundPercent: 0 }])
    expect(termsLine(launchTermsOf({ firstDays: 14, firstPercent: 0, secondDays: 7, secondPercent: 0 }))).toBe('No refund.')
    expect(termsLine(launchTermsOf({ firstDays: 30, firstPercent: 50, secondDays: 14, secondPercent: 50 }))).toBe(termsLine([{ minDaysBefore: 30, refundPercent: 50 }, { minDaysBefore: 0, refundPercent: 0 }]))
  })
  it('keep their steps in order', () => {
    expect(checkRules(LAUNCH_TERMS_RULES, { ...L, secondDays: 14 })).toEqual({ error: 'The second step must start fewer days before than the first.' })
    expect(checkRules(LAUNCH_TERMS_RULES, { ...L, firstPercent: 40 })).toEqual({ error: 'Cancelling later can\'t give back more than cancelling earlier.' })
    expect(checkRules(LAUNCH_TERMS_RULES, { ...L, firstDays: 91 })).toHaveProperty('error')
  })
  it('a booking keeps the terms it was made under; one made before has the terms as built', () => {
    const stricter = launchTermsOf({ firstDays: 21, firstPercent: 100, secondDays: 10, secondPercent: 25 })
    const base = { why: 'guest' as const, status: 'paid', tripDate: '2027-03-20', today: '2027-03-08', policy: null, lines: [{ amountPesewas: 100_000, status: 'accepted', refundTiers: null }], payments: [{ id: 'p', reference: 'r', paidAt: null, refundable: 100_000, payerId: null }] }
    // 12 days before: half back under the terms as built, a quarter under the stricter ones it was booked with
    expect(planCancel(base).refundPesewas).toBe(50_000)
    expect(planCancel({ ...base, launchTerms: stricter }).refundPesewas).toBe(25_000)
    expect(droppedRefund({ amountPesewas: 100_000, terms: null, policy: null, launchTerms: stricter, tripDate: '2027-03-20', today: '2027-03-08', totalPesewas: 100_000, discountPesewas: 0 })).toBe(25_000)
    expect(droppedRefund({ amountPesewas: 100_000, terms: null, policy: null, tripDate: '2027-03-20', today: '2027-03-08', totalPesewas: 100_000, discountPesewas: 0 })).toBe(50_000)
  })
  it('are part of the booking terms\' version, and Help says them', () => {
    const stricter = launchTermsOf({ firstDays: 21, firstPercent: 100, secondDays: 10, secondPercent: 25 })
    expect(bookingTermsVersion(BOOKING_DEFAULTS, PARTNER_ANSWER_DEFAULTS, stricter)).not.toBe(BOOKING_TERMS_VERSION)
    setHelpFacts({ launchTerms: stricter })
    expect(fillHelpFacts('{{launch-terms}}')).toBe(termsLine(stricter))
    setHelpFacts({ launchTerms: LAUNCH_TERMS })
    expect(fillHelpFacts('{{launch-terms}}')).toBe('Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days.')
  })
})

describe('Paystack\'s fee and the transfer cap (#659)', () => {
  it('default to 1.95% and GH₵20,000, inside Paystack\'s own GH₵50,000', () => {
    expect(PAYSTACK_DEFAULTS).toEqual({ feeBp: 195, transferCapPesewas: 2_000_000 })
    expect(feeRate(PAYSTACK_DEFAULTS)).toBe(PAYSTACK_FEE_GH)
    expect(checkRules(PAYSTACK_RULES, { ...PAYSTACK_DEFAULTS, feeBp: 501 })).toHaveProperty('error')
    expect(checkRules(PAYSTACK_RULES, { ...PAYSTACK_DEFAULTS, transferCapPesewas: 5_000_001 })).toHaveProperty('error')
    expect(checkRules(PAYSTACK_RULES, { ...PAYSTACK_DEFAULTS, transferCapPesewas: 9_999 })).toHaveProperty('error')
  })
  it('a higher fee raises a net-rate guest price; a commission price stays the partner\'s', () => {
    const net = { rateBasis: 'net_rate', netRatePesewas: 30_000, publicPricePesewas: null, markupPercent: 15 }
    // 300 × 1.15 = 345; ÷ 0.9805 = 351.86 → 352; ÷ 0.97 = 355.67 → 356
    expect(guestPricePesewas(net)).toBe(35_200)
    expect(guestPricePesewas(net, 0.03)).toBe(35_600)
    expect(guestPricePesewas({ ...net, rateBasis: 'commission', publicPricePesewas: 40_000 }, 0.03)).toBe(40_000)
    expect(marginParts(net, [], 0.03)!.feePesewas).toBe(1068)
  })
  it('the monthly totals use the fee in force in each month: a change never restates past months', () => {
    const changes = [{ at: '2027-03-10T09:00:00.000Z', fee: 0.03 }, { at: '2027-05-01T00:00:00.000Z', fee: 0.025 }]
    expect(feeInMonth('2027-02', changes)).toBe(0.0195)
    expect(feeInMonth('2027-03', changes)).toBe(0.03)
    expect(feeInMonth('2027-04', changes)).toBe(0.03)
    expect(feeInMonth('2027-05', changes)).toBe(0.025)
    const cell = (month: string) => ({ month, theme: 'x', bookings: 1, guests: 2, takingsPesewas: 100_000, refundsPesewas: 0, partnersOwedPesewas: 0, partnersPaidPesewas: 0 })
    const rows = totalsRows(['2027-02', '2027-04'], [cell('2027-02'), cell('2027-04')], m => feeInMonth(m, changes))
    expect(rows.filter(r => r.theme === 'all').map(r => r.feesPesewas)).toEqual([1950, 3000])
  })
  it('the review before a save says a new fee changes prices', () => {
    expect(PAYSTACK_RULES.reviewNote).toMatch(/changes guest prices/)
  })
  it('margins, floors and the monthly totals count the fee given', () => {
    expect(marginOfBooking([], 0, 100_000, 0.03).feePesewas).toBe(3000)
    expect(marginOfBooking([], 0, 100_000).feePesewas).toBe(1950)
    expect(keptAt(10_000, { partnerPesewas: 5000, taxes: [], fee: 0.03 })).toBe(4700)
    expect(floorPrice({ partnerPesewas: 9_700, taxes: [], fee: 0.03 })).toBe(10_000)
    const cell = { month: '2027-01', theme: 'x', bookings: 1, guests: 2, takingsPesewas: 100_000, refundsPesewas: 0, partnersOwedPesewas: 0, partnersPaidPesewas: 0 }
    expect(totalsRows(['2027-01'], [cell], 0.03)[0]!.feesPesewas).toBe(3000)
  })
})
