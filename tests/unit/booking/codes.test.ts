import { describe, expect, it } from 'vitest'
import {
  affiliateShare, afterRefund, bookingMargin, countedOf, marginOfKept, offerProblem, referralCode, showReferralCode, buyerRefundable, cardAmountOk, cardPays, cardTerms, CODE_ALPHABET, DEFAULT_CODE_SETTINGS, extendedUntil, foundingCode, foundingOff, foundingUntil,
  giftCardCode, looksLikeGiftCard, normaliseGiftCode, settingsDiff, settingsProblems, spendRefusal, withDefaults
} from '../../../layers/booking/shared/utils/codes'
import { nextCharge } from '../../../layers/booking/shared/utils/payments'

const copy = () => JSON.parse(JSON.stringify(DEFAULT_CODE_SETTINGS)) as typeof DEFAULT_CODE_SETTINGS
const fields = (s: typeof DEFAULT_CODE_SETTINGS) => settingsProblems(s).map(p => p.field)

describe('code settings (D170, D171)', () => {
  it('starts with everything off and inside its own bounds', () => {
    expect(DEFAULT_CODE_SETTINGS.giftCards.selling).toBe(false)
    expect(DEFAULT_CODE_SETTINGS.referral.enabled).toBe(false)
    expect(DEFAULT_CODE_SETTINGS.affiliate.enabled).toBe(false)
    expect(settingsProblems(DEFAULT_CODE_SETTINGS)).toEqual([])
  })

  it('refuses amounts outside the bounds, part cedis and a range upside down', () => {
    const s = copy()
    s.giftCards.maxPesewas = 2_000_000_00
    expect(fields(s)).toContain('giftCards.maxPesewas')
    const t = copy()
    t.giftCards.minPesewas = 20050
    expect(fields(t)).toContain('giftCards.minPesewas')
    const u = copy()
    u.giftCards.minPesewas = 400000
    u.giftCards.maxPesewas = 300000
    expect(fields(u)).toContain('giftCards.maxPesewas')
  })

  it('needs every preset inside the range, whole cedis, at most six and none twice', () => {
    const s = copy()
    s.giftCards.presetsPesewas = [30000, 30000]
    expect(fields(s)).toContain('giftCards.presetsPesewas')
    s.giftCards.presetsPesewas = [10000]
    expect(fields(s)).toContain('giftCards.presetsPesewas')
    s.giftCards.presetsPesewas = [30000, 40000, 50000, 60000, 70000, 80000, 90000]
    expect(fields(s)).toContain('giftCards.presetsPesewas')
  })

  it('keeps a referral discount below the minimum booking, so a guest always pays', () => {
    const s = copy()
    s.referral.friendOffPesewas = 50000
    expect(fields(s)).toContain('referral.friendOffPesewas')
  })

  it('bounds the affiliate share by its kind: up to 50% of margin, or whole cedis up to GH₵1,000', () => {
    const s = copy()
    s.affiliate.shareValue = 5001
    expect(fields(s)).toContain('affiliate.shareValue')
    s.affiliate.shareKind = 'fixed'
    s.affiliate.shareValue = 5000
    expect(fields(s)).toEqual([])
    s.affiliate.shareValue = 5001
    expect(fields(s)).toContain('affiliate.shareValue')
    s.affiliate.shareValue = 100_100
    expect(fields(s)).toContain('affiliate.shareValue')
  })

  it('refuses wrong types: text for a number, a string for on or off', () => {
    const s = withDefaults({ giftCards: { selling: 'yes', validMonths: '12' } })
    expect(fields(s)).toEqual(expect.arrayContaining(['giftCards.selling', 'giftCards.validMonths']))
  })

  it('keeps only known settings, over the first values', () => {
    const s = withDefaults({ giftCards: { selling: true, sneaky: 1 }, other: { x: 1 } })
    expect(s.giftCards.selling).toBe(true)
    expect(s.giftCards.minPesewas).toBe(DEFAULT_CODE_SETTINGS.giftCards.minPesewas)
    expect('sneaky' in s.giftCards).toBe(false)
    expect('other' in s).toBe(false)
  })

  it('lists what changed for the review and the history', () => {
    const s = copy()
    s.giftCards.selling = true
    s.affiliate.linkDays = 14
    expect(settingsDiff(DEFAULT_CODE_SETTINGS, s)).toEqual([
      { field: 'giftCards.selling', before: false, after: true },
      { field: 'affiliate.linkDays', before: 30, after: 14 }
    ])
  })
})

describe('gift card codes (D170)', () => {
  it('makes SNX- and 12 characters from the readable alphabet', () => {
    const code = giftCardCode(new Uint8Array(Array.from({ length: 12 }, (_, i) => i * 21)))
    expect(code).toMatch(/^SNX-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(CODE_ALPHABET).toHaveLength(32)
    expect(CODE_ALPHABET).not.toMatch(/[ILOU]/)
  })

  it('spreads evenly: every character is equally likely for each byte value', () => {
    const counts = new Map<string, number>()
    for (let b = 0; b < 256; b++) {
      const c = giftCardCode(new Uint8Array(12).fill(b)).slice(4, 5)
      counts.set(c, (counts.get(c) ?? 0) + 1)
    }
    expect(counts.size).toBe(32)
    expect(new Set(counts.values())).toEqual(new Set([8]))
  })

  it('reads a code typed loosely: lower case, spaces, O for 0, I and L for 1', () => {
    expect(normaliseGiftCode('snx 0a1b 2c3d 4e5f')).toBe('SNX-0A1B-2C3D-4E5F')
    expect(normaliseGiftCode('SNX-OAIB-2C3D-4E5F')).toBe('SNX-0A1B-2C3D-4E5F')
    expect(normaliseGiftCode('0A1B2C3D4E5F')).toBe('SNX-0A1B-2C3D-4E5F')
    expect(normaliseGiftCode('SNX-0A1B-2C3D-4E5')).toBeNull()
    expect(normaliseGiftCode('SNX-0A1B-2C3D-4E5U')).toBeNull()
    expect(looksLikeGiftCard(' snx-123')).toBe(true)
    expect(looksLikeGiftCard('TROTRO10')).toBe(false)
  })
})

describe('gift card rules (D170)', () => {
  const g = DEFAULT_CODE_SETTINGS.giftCards

  it('sells whole cedi amounts inside the range only', () => {
    expect(cardAmountOk(30000, g)).toBe(true)
    expect(cardAmountOk(25000, g)).toBe(true)
    expect(cardAmountOk(19900, g)).toBe(false)
    expect(cardAmountOk(500100, g)).toBe(false)
    expect(cardAmountOk(30050, g)).toBe(false)
    expect(cardAmountOk('30000', g)).toBe(false)
  })

  it('copies its terms when made: a year to use, 14 days to refund, the end of a short month kept', () => {
    expect(cardTerms('2027-01-31', { ...g, validMonths: 1 })).toEqual({ validUntil: '2027-02-28', refundUntil: '2027-02-14', extendDays: 30, hostIds: null })
    expect(cardTerms('2026-12-16', g).validUntil).toBe('2027-12-16')
    expect(cardTerms('2026-12-16', { ...g, refundDays: 0 }).refundUntil).toBeNull()
    // Expiry is a setting (#549): 0 months is a card with no end date
    expect(cardTerms('2026-12-16', { ...g, validMonths: 0 }).validUntil).toBe('9999-12-31')
    expect(spendRefusal({ status: 'active', balancePesewas: 100, validUntil: '9999-12-31', hostIds: null }, 'x', '2090-01-01')).toBeNull()
  })

  it('moves the use-by date out when a refund lands on a card near its end, never in', () => {
    expect(extendedUntil('2027-01-05', '2027-01-01', 30)).toBe('2027-01-31')
    expect(extendedUntil('2027-12-16', '2027-01-01', 30)).toBe('2027-12-16')
  })

  it('says why a card can\'t pay', () => {
    const card = { status: 'active', balancePesewas: 10000, validUntil: '2027-12-16', hostIds: null }
    const host = '11111111-1111-1111-1111-111111111111'
    expect(spendRefusal(card, host, '2027-12-16')).toBeNull()
    expect(spendRefusal(card, host, '2027-12-17')).toBe('expired')
    expect(spendRefusal(null, host, '2027-01-01')).toBe('not_found')
    expect(spendRefusal({ ...card, status: 'frozen' }, host, '2027-01-01')).toBe('frozen')
    expect(spendRefusal({ ...card, status: 'pending' }, host, '2027-01-01')).toBe('not_active')
    expect(spendRefusal({ ...card, balancePesewas: 0 }, host, '2027-01-01')).toBe('empty')
    expect(spendRefusal({ ...card, hostIds: ['22222222-2222-2222-2222-222222222222'] }, host, '2027-01-01')).toBe('wrong_host')
  })

  it('pays the smaller of the balance and what is due', () => {
    expect(cardPays(30000, 45000)).toBe(30000)
    expect(cardPays(50000, 45000)).toBe(45000)
  })

  it('goes back to the buyer only never used, bought, active and within its window', () => {
    const c = { status: 'active', source: 'sale', amountPesewas: 30000, balancePesewas: 30000, refundUntil: '2027-01-01', used: false }
    expect(buyerRefundable(c, '2027-01-01')).toBe(true)
    expect(buyerRefundable(c, '2027-01-02')).toBe(false)
    expect(buyerRefundable({ ...c, balancePesewas: 29999 }, '2027-01-01')).toBe(false)
    expect(buyerRefundable({ ...c, source: 'referral' }, '2027-01-01')).toBe(false)
    expect(buyerRefundable({ ...c, refundUntil: null }, '2027-01-01')).toBe(false)
    // Spent, then filled again by a refund onto the card: still not the buyer's to take back (D170)
    expect(buyerRefundable({ ...c, used: true }, '2027-01-01')).toBe(false)
  })

  it('after a card paid part of a deposit, asks for the rest of the deposit, then the balance', () => {
    const b = { totalPesewas: 100000, depositPesewas: 30000, status: 'awaiting_payment' }
    const organiser = { id: 'p1', number: 1, sharePesewas: null }
    const card = { id: 'c', payerId: 'p1', amountPesewas: 20000, status: 'success' }
    expect(nextCharge(b, organiser, [card])).toEqual({ amountPesewas: 10000, purpose: 'deposit' })
    expect(nextCharge(b, organiser, [card, { id: 'd', payerId: 'p1', amountPesewas: 10000, status: 'success' }])).toEqual({ amountPesewas: 70000, purpose: 'balance' })
    expect(nextCharge({ totalPesewas: 50000, depositPesewas: 50000, status: 'awaiting_payment' }, organiser, [card])).toEqual({ amountPesewas: 30000, purpose: 'full' })
  })
})

describe('affiliate share (D171)', () => {
  it('takes a share of margin in basis points, rounded down, or the fixed amount a booking', () => {
    expect(affiliateShare(100000, { kind: 'margin_percent', value: 1000 })).toBe(10000)
    expect(affiliateShare(33333, { kind: 'margin_percent', value: 1000 })).toBe(3333)
    expect(affiliateShare(-100, { kind: 'margin_percent', value: 1000 })).toBe(0)
    expect(affiliateShare(4000, { kind: 'fixed', value: 5000 })).toBe(5000)
    expect(affiliateShare(0, { kind: 'fixed', value: 5000 })).toBe(5000)
  })
})

describe('receipts for gift card money (D170)', async () => {
  const { receiptMessage } = await import('../../../layers/booking/shared/utils/receipt')
  const base = { brand: { name: 'Senchi', short: 'Senchi', tagline: '' }, sellerName: '82Brands', link: 'https://x/booking/SNCH-001', code: 'SNCH-001', tripDate: '2027-02-01', amountPesewas: 20000, reference: 'SNCH-001-1-1-GC', at: '2027-01-10', paidPesewas: 20000, refundedPesewas: 0, totalPesewas: 100000 }
  it('names the card by its last four when it paid', () => {
    expect(receiptMessage({ ...base, kind: 'payment', channel: 'gift_card', giftCardLast4: '4E5F' }).text).toContain('Paid: GH₵200.00 by gift card ending 4E5F on 10 Jan 2027')
  })
  it('says a refund went back onto the card, ready now, not to a bank', () => {
    const t = receiptMessage({ ...base, kind: 'refund', giftCardLast4: '4E5F', refundedPesewas: 20000 }).text
    expect(t).toContain('back onto the gift card ending 4E5F')
    expect(t).not.toContain('working days')
  })
})

describe('referral codes (D171)', () => {
  it('starts with up to three letters of the first name, then four random characters', () => {
    const r = new Uint8Array([7, 20, 2, 26])
    expect(referralCode('Ama', r)).toBe('AMA7M2T')
    expect(showReferralCode(referralCode('Ama', r))).toBe('AMA-7M2T')
    expect(referralCode('Jo', r)).toBe('JO7M2T')
    expect(showReferralCode('JO7M2T')).toBe('JO-7M2T')
    expect(referralCode('Ẹ̀kọ́', r)).toBe('EKO7M2T')
    expect(referralCode('李', r)).toBe('FRND7M2T')
    expect(referralCode('Akosua', r)).toMatch(/^[A-Z0-9]{3,24}$/)
  })
})

describe('what 82Brands kept, for an affiliate (D171)', () => {
  it('is each partner stop less what the partner is paid, less money off and Paystack\'s 1.95%', () => {
    const lines = [
      { amountPesewas: 60000, units: 4, unitNetPesewas: 12000, status: 'accepted' }, // kept 12,000
      { amountPesewas: 100000, units: 1, unitNetPesewas: null, status: 'held' }, // the host's own: not counted
      { amountPesewas: 30000, units: 2, unitNetPesewas: 10000, status: 'cancelled' } // gone: not counted
    ]
    expect(bookingMargin(lines, 0, 0)).toBe(12000)
    expect(bookingMargin(lines, 5000, 160000)).toBe(12000 - 5000 - 3120)
    expect(bookingMargin(lines, 20000, 0)).toBe(0)
  })
})

describe('a trip refunded in part (#845, D367)', () => {
  // The manual's example: GH₵450 paid for 2 × GH₵250 less GH₵50 off, the partner paid 2 × GH₵200
  const lines = [{ amountPesewas: 50000, units: 2, unitNetPesewas: 20000, status: 'accepted' }]
  const trip = (keptPesewas: number, paystackPesewas = 45000) => ({ keptPesewas, totalPesewas: 45000, paystackPesewas })
  const none = { keptPesewas: 0, totalPesewas: 0, paystackPesewas: 0 }
  const order = { amountPesewas: 6000, units: 1, unitNetPesewas: 5000, status: 'accepted', inStay: true }
  const orders = (keptPesewas = 6000) => ({ keptPesewas, totalPesewas: 6000, paystackPesewas: 6000 })
  const margin = (kept: number, rule: 'in_proportion' | 'whole' = 'in_proportion') => marginOfKept(lines, 5000, trip(kept), none, rule).marginPesewas

  it('is the margin as it was when nothing went back', () => {
    expect(margin(45000)).toBe(4122)
    expect(margin(45000, 'whole')).toBe(4122)
    expect(marginOfKept([...lines, order], 5000, trip(45000), orders(), 'in_proportion')).toMatchObject({ marginPesewas: 4122 + 883, refundedPesewas: 0 })
  })
  it('falls in proportion to what was kept, and what was taken off is kept with it', () => {
    expect(marginOfKept(lines, 5000, trip(5000), none, 'in_proportion')).toMatchObject({ marginPesewas: 458, feePesewas: 878, refundedPesewas: 3664, keptPesewas: 5000 })
  })
  it('never rises: with an order, with money off above what the trip made, whatever way it was paid', () => {
    for (const [off, paystack, withOrder] of [[5000, 45000, false], [5000, 45000, true], [5000, 20000, true], [10000, 40000, true], [12000, 38000, true], [12000, 0, true]] as const) {
      const at = (kept: number, ordersKept: number) => marginOfKept(withOrder ? [...lines, order] : lines, off, { keptPesewas: kept, totalPesewas: 50000 - off, paystackPesewas: paystack }, withOrder ? orders(ordersKept) : none, 'in_proportion').marginPesewas
      let last = at(50000 - off, 6000)
      for (let kept = 49000 - off; kept >= 0; kept -= 1000) {
        const m = at(kept, 6000)
        expect(m, `${off} off, GH₵${kept / 100} kept`).toBeLessThanOrEqual(last)
        expect(at(kept, 0), 'the order given back too').toBeLessThanOrEqual(m)
        last = m
      }
      expect(last).toBe(0)
    }
  })
  it('stays whole when set so, while anything is kept, and says what was kept', () => {
    expect(marginOfKept(lines, 5000, trip(5000), none, 'whole')).toMatchObject({ marginPesewas: 4122, keptPesewas: 5000, refundedPesewas: 0 })
    expect(margin(0, 'whole')).toBe(0)
  })
  it('counts an in-stay order by what was kept of it, and not beside a trip refunded in full', () => {
    // A ninth of the trip's 41.22, and the order's 10.00 less Paystack's 1.17
    expect(marginOfKept([...lines, order], 5000, trip(5000), orders(), 'in_proportion').marginPesewas).toBe(1341)
    expect(marginOfKept([...lines, order], 5000, trip(5000), orders(3000), 'in_proportion').marginPesewas).toBe(900)
    expect(marginOfKept([...lines, order], 5000, trip(5000), orders(0), 'in_proportion').marginPesewas).toBe(458)
    expect(marginOfKept([...lines, order], 5000, trip(0), orders(), 'in_proportion').marginPesewas).toBe(0)
  })
  it('puts the fee on what came by Paystack before a part refund, and never on a second payment sent back', () => {
    // Half by gift card: the fee is on the other half, whichever half went back
    expect(countedOf({ keptPesewas: 22500, totalPesewas: 45000 }, { inPesewas: 22500, staysPesewas: 0 })).toBe(22500)
    expect(countedOf({ keptPesewas: 22500, totalPesewas: 45000 }, { inPesewas: 22500, staysPesewas: 22500 })).toBe(22500)
    expect(countedOf({ keptPesewas: 45000, totalPesewas: 45000 }, { inPesewas: 67500, staysPesewas: 45000 })).toBe(45000)
    expect(countedOf({ keptPesewas: 5000, totalPesewas: 45000 }, { inPesewas: 90000, staysPesewas: 5000 })).toBe(45000)
  })
  it('takes no more for a trip that cost less than was paid', () => {
    expect(marginOfKept(lines, 5000, trip(50000), none, 'in_proportion')).toMatchObject({ keptPesewas: 45000, marginPesewas: 4122 })
  })
  it('does the same to a fixed amount, rounded down', () => {
    const k = (keptPesewas: number) => ({ keptPesewas, totalPesewas: 45000 })
    expect(afterRefund(5000, k(5000), 'in_proportion')).toBe(555)
    expect(afterRefund(10000, k(5000), 'in_proportion')).toBe(1111)
    expect(afterRefund(5000, k(5000), 'whole')).toBe(5000)
    expect(afterRefund(5000, k(0), 'whole')).toBe(0)
    expect(afterRefund(5000, k(50000), 'in_proportion')).toBe(5000)
  })
  it('takes only the two choices, and gives settings saved before there was one the first', () => {
    const s = copy()
    s.affiliate.partRefund = 'nearly' as never
    s.referral.partRefund = undefined as never
    expect(fields(s)).toEqual(['referral.partRefund', 'affiliate.partRefund'])
    const { partRefund: _p, ...before } = copy().affiliate
    expect(withDefaults({ ...copy(), affiliate: before }).affiliate.partRefund).toBe('in_proportion')
  })
})

describe('offer codes set in the dashboard (D171)', () => {
  const ok = { label: 'Launch', amounts: { 'birthday-getaway': 10000 }, minSpend: {}, maxUses: 50, startsOn: '2027-01-01', endsOn: '2027-03-31', active: true }
  const themes = ['birthday-getaway', 'lakeside-day']
  it('takes a good code', () => expect(offerProblem(ok, themes)).toBeNull())
  it('refuses an unknown occasion, part cedis, no amounts, a minimum at or below the money off, and dates the wrong way round', () => {
    expect(offerProblem({ ...ok, amounts: { nope: 10000 } }, themes)).toMatch(/isn't an occasion/)
    expect(offerProblem({ ...ok, amounts: { 'birthday-getaway': 10050 } }, themes)).toMatch(/whole cedis/)
    expect(offerProblem({ ...ok, amounts: {} }, themes)).toMatch(/at least one/)
    expect(offerProblem({ ...ok, minSpend: { 'birthday-getaway': 10000 } }, themes)).toMatch(/always pays/)
    expect(offerProblem({ ...ok, minSpend: { 'lakeside-day': 50000 } }, themes)).toMatch(/goes with an occasion/)
    expect(offerProblem({ ...ok, endsOn: '2026-12-31' }, themes)).toMatch(/on or after/)
    expect(offerProblem({ ...ok, maxUses: -1 }, themes)).toMatch(/Uses/)
  })
})

describe('founding guests (#65, D315)', () => {
  it('starts off, at the playbook\'s offer: 25% for 10 weeks, 24 stays', () => {
    const f = DEFAULT_CODE_SETTINGS.founding
    expect([f.enabled, f.percentOff, f.weeks, f.maxStays, f.startsOn]).toEqual([false, 25, 10, 24, null])
  })
  it('needs a first night before it can be on, and keeps every number inside its bounds', () => {
    const s = copy()
    s.founding.enabled = true
    expect(fields(s)).toEqual(['founding.startsOn'])
    s.founding.startsOn = '2028-04-07'
    expect(fields(s)).toEqual([])
    Object.assign(s.founding, { percentOff: 60, weeks: 0, maxStays: 500, startsOn: '2028-02-30', hostIds: [] })
    expect(fields(s)).toEqual(['founding.percentOff', 'founding.weeks', 'founding.maxStays', 'founding.startsOn', 'founding.hostIds'])
  })
  it('never asks for a review in return', () => {
    const s = copy()
    s.founding.asks = 'An honest review on Google and a call.'
    expect(fields(s)).toEqual(['founding.asks'])
    s.founding.asks = 'Two Reviews please, thanks.'
    expect(fields(s)).toEqual(['founding.asks'])
  })
  it('covers ten whole weeks of arrivals', () => {
    expect(foundingUntil({ startsOn: '2028-04-07', weeks: 10 })).toBe('2028-06-15')
    expect(foundingUntil({ startsOn: null, weeks: 10 })).toBeNull()
  })
  it('takes the percent of the rooms, down to the pesewa', () => {
    expect(foundingOff(176_000, 25)).toBe(44_000)
    expect(foundingOff(70_401, 25)).toBe(17_600)
    expect(foundingOff(0, 25)).toBe(0)
  })
  it('makes codes a guest can type', () => {
    expect(foundingCode(new Uint8Array([0, 1, 31, 32, 200, 255]))).toMatch(/^FOUND[0-9A-HJKMNP-TV-Z]{6}$/)
  })
})
