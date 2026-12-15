import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normaliseCode, promoMessage, promoOutcome, type PromoRule } from '../../../layers/catalogue/shared/utils/promo'
import { quoteDay, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'

const launch: PromoRule = { code: 'LAUNCH', label: 'Launch offer', amounts: { 'lake-day-out': 15000, 'romantic-weekend': 25000 }, maxUses: 20, startsOn: null, endsOn: null, active: true }
const at = (o: Partial<{ theme: string, today: string, uses: number }> = {}) => ({ code: 'LAUNCH', theme: 'lake-day-out', today: '2027-01-10', uses: 0, ...o })

describe('offer codes (#275, D100)', () => {
  it('reads a code as typed', () => {
    expect(normaliseCode(' launch ')).toBe('LAUNCH')
    expect(normaliseCode('lau-nch')).toBe('LAUNCH')
    expect(normaliseCode('no')).toBe('')
    expect(normaliseCode('launch!')).toBe('')
  })
  it('takes GH₵150 off a lake day-out and GH₵250 off a romantic weekend', () => {
    expect(promoOutcome(launch, at())).toEqual({ ok: true, code: 'LAUNCH', label: 'Launch offer', amountPesewas: 15000, left: 20 })
    expect(promoOutcome(launch, at({ theme: 'romantic-weekend' }))).toMatchObject({ ok: true, amountPesewas: 25000 })
  })
  it('doesn\'t apply to an occasion it doesn\'t list', () => {
    expect(promoOutcome(launch, at({ theme: 'team-day-out' }))).toEqual({ ok: false, code: 'LAUNCH', reason: 'not_this_occasion' })
  })
  it('stops at its 20th booking', () => {
    expect(promoOutcome(launch, at({ uses: 19 }))).toMatchObject({ ok: true, left: 1 })
    expect(promoOutcome(launch, at({ uses: 20 }))).toEqual({ ok: false, code: 'LAUNCH', reason: 'used_up' })
  })
  it('counts only inside its dates, both days included', () => {
    const dated = { ...launch, startsOn: '2027-01-01', endsOn: '2027-01-31' }
    expect(promoOutcome(dated, at({ today: '2026-12-31' }))).toMatchObject({ reason: 'not_yet' })
    expect(promoOutcome(dated, at({ today: '2027-01-01' }))).toMatchObject({ ok: true })
    expect(promoOutcome(dated, at({ today: '2027-01-31' }))).toMatchObject({ ok: true })
    expect(promoOutcome(dated, at({ today: '2027-02-01' }))).toMatchObject({ reason: 'ended' })
  })
  it('an unknown or withdrawn code says nothing about itself', () => {
    expect(promoOutcome(null, at())).toEqual({ ok: false, code: 'LAUNCH', reason: 'unknown' })
    expect(promoOutcome({ ...launch, active: false }, at())).toEqual({ ok: false, code: 'LAUNCH', reason: 'unknown' })
    expect(promoMessage('unknown')).toMatch(/isn't one I know/)
  })
})

describe('the quote engine takes the discount off the total, and the deposit follows (D39)', () => {
  const boat: QuoteStop = { product: 'boat', label: 'Boat', priceBasis: 'per_person', guestPricePesewas: 40000, minGuests: 1, maxGuests: null, bookingMode: 'instant', rules: [], exceptions: [] }
  const input = { date: '2027-03-10', guests: 2, depositPercent: 30, balanceDaysBefore: 7, today: '2027-01-10' }
  it('800.00 less 150.00 = 650.00; 30% deposit 195.00, balance 455.00', () => {
    const q = quoteDay([boat], { ...input, discountPesewas: 15000 })
    expect(q.pricedTotalPesewas).toBe(80000)
    expect(q.discountPesewas).toBe(15000)
    expect(q.totalPesewas).toBe(65000)
    expect(q.depositPesewas).toBe(19500)
    expect(q.balancePesewas).toBe(45500)
    expect(q.perPersonPesewas).toBe(32500)
  })
  it('never more than the total', () => {
    expect(quoteDay([boat], { ...input, guests: 1, discountPesewas: 99999 }).totalPesewas).toBe(0)
  })
  it('nothing comes off a day with a stop still to price', () => {
    const q = quoteDay([boat, { ...boat, product: 'tbc', guestPricePesewas: null, priceBasis: null }], { ...input, discountPesewas: 15000 })
    expect(q.totalPesewas).toBeNull()
    expect(q.discountPesewas).toBe(0)
  })
  it('without a code, nothing changes', () => {
    expect(quoteDay([boat], input).discountPesewas).toBe(0)
    expect(quoteDay([boat], input).totalPesewas).toBe(80000)
  })
})

describe('seeds/promo-codes.json', () => {
  const root = resolve(__dirname, '../../..')
  const codes = JSON.parse(readFileSync(`${root}/seeds/promo-codes.json`, 'utf8')).codes as PromoRule[]
  const themes = JSON.parse(readFileSync(`${root}/seeds/themes.json`, 'utf8')).themes as Array<{ slug: string, status: string }>
  it('has the launch code: GH₵150 off a lake day-out, GH₵250 off a romantic weekend, 20 bookings', () => {
    const l = codes.find(c => c.code === 'LAUNCH')!
    expect(l.amounts).toEqual({ 'lake-day-out': 15000, 'romantic-weekend': 25000 })
    expect(l.maxUses).toBe(20)
  })
  it('every code is valid, and names only bookable occasions with whole pesewas', () => {
    for (const c of codes) {
      expect(normaliseCode(c.code)).toBe(c.code)
      for (const [slug, amount] of Object.entries(c.amounts)) {
        expect(themes.find(t => t.slug === slug)?.status, slug).toBe('bookable')
        expect(Number.isInteger(amount) && amount > 0).toBe(true)
      }
    }
  })
})
