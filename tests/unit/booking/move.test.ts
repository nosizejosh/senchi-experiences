import { describe, expect, it } from 'vitest'
import { cantMove, moveMoney, netAfterMove, staffPriced, type MoveMoneyInput } from '../../../layers/booking/shared/utils/move'

// A Romantic weekend: 30% deposit, the rest 7 days before (the brief's booking terms)
const terms = { depositPercent: 30, balanceDaysBefore: 7 }
const base: MoveMoneyInput = { status: 'confirmed', totalPesewas: 395_000, discountPesewas: 0, newEnginePesewas: 395_000, keepPrice: false, netPaidPesewas: 118_500, policy: terms, newDate: '2027-03-20', today: '2027-01-10', quoteValidUntil: null }

describe('which bookings move (#377, D145)', () => {
  it('moves requests, quotes and booked days; refuses one being paid, waiting on a partner, or ended', () => {
    for (const s of ['requested', 'quoted', 'confirmed', 'balance_due', 'paid']) expect(cantMove(s)).toBeNull()
    expect(cantMove('awaiting_payment')).toMatch(/paying now/)
    expect(cantMove('awaiting_partner')).toMatch(/partner still has to answer/)
    for (const s of ['completed', 'cancelled', 'refunded', 'expired']) expect(cantMove(s)).toMatch(/ended/)
  })
  it('keeps staff prices on a request, a quote, and a booking that started as one', () => {
    expect(staffPriced({ status: 'quoted', quotedAt: null })).toBe(true)
    expect(staffPriced({ status: 'confirmed', quotedAt: '2027-01-02T10:00:00Z' })).toBe(true)
    expect(staffPriced({ status: 'confirmed', quotedAt: null })).toBe(false)
  })
})

describe('the money on the new day (#377, D145)', () => {
  it('a weekend moved to a peak date costs the engine\'s new price; the deposit paid stays and the balance grows', () => {
    const m = moveMoney({ ...base, newEnginePesewas: 455_000 })
    expect(m).toEqual({ ok: true, totalPesewas: 455_000, depositPesewas: 136_500, balancePesewas: 318_500, balanceDueDate: '2027-03-13', status: 'confirmed', quoteValidUntil: null, changePesewas: 60_000 })
  })
  it('keeps the price when asked, re-dating the balance', () => {
    const m = moveMoney({ ...base, newEnginePesewas: 455_000, keepPrice: true })
    expect(m).toMatchObject({ ok: true, totalPesewas: 395_000, balanceDueDate: '2027-03-13', changePesewas: 0 })
  })
  it('refuses a cheaper day than what is paid: that is a refund, which cancelling does', () => {
    const m = moveMoney({ ...base, status: 'paid', netPaidPesewas: 395_000, newEnginePesewas: 300_000 })
    expect(m.ok).toBe(false)
    expect(m.ok ? '' : m.reason).toMatch(/costs less than the guest has paid/)
  })
  it('refuses a quote part-paid by a gift card moved below what the card paid (#569)', () => {
    const m = moveMoney({ ...base, status: 'quoted', totalPesewas: 395_000, netPaidPesewas: 200_000, keepPrice: false, newEnginePesewas: 150_000 })
    expect(m.ok).toBe(false)
    expect(m.ok ? '' : m.reason).toMatch(/costs less than the guest has paid/)
    // Above what the card paid, the quote moves and stays a quote
    expect(moveMoney({ ...base, status: 'quoted', netPaidPesewas: 200_000, keepPrice: false, newEnginePesewas: 250_000 })).toMatchObject({ ok: true, status: 'quoted', totalPesewas: 250_000 })
  })
  it('a cheaper day still above what is paid lowers the balance', () => {
    expect(moveMoney({ ...base, newEnginePesewas: 300_000 })).toMatchObject({ ok: true, totalPesewas: 300_000, balancePesewas: 210_000, changePesewas: -95_000 })
  })
  it('a booking paid in full that now costs more is confirmed again with the difference to pay', () => {
    expect(moveMoney({ ...base, status: 'paid', netPaidPesewas: 395_000, newEnginePesewas: 455_000 })).toMatchObject({ ok: true, status: 'confirmed', totalPesewas: 455_000 })
  })
  it('a balance-due booking whose new total is covered is paid', () => {
    expect(moveMoney({ ...base, status: 'balance_due', netPaidPesewas: 300_000, newEnginePesewas: 300_000 })).toMatchObject({ ok: true, status: 'paid' })
  })
  it('takes the same offer code amount off the new price, never below a cedi', () => {
    expect(moveMoney({ ...base, discountPesewas: 25_000, totalPesewas: 370_000, newEnginePesewas: 455_000 })).toMatchObject({ ok: true, totalPesewas: 430_000 })
    expect(moveMoney({ ...base, status: 'confirmed', netPaidPesewas: 0, discountPesewas: 25_000, newEnginePesewas: 20_000 })).toMatchObject({ ok: true, totalPesewas: 100 })
  })
  it('inside the balance window the whole total is due (D57)', () => {
    expect(moveMoney({ ...base, newDate: '2027-01-14' })).toMatchObject({ ok: true, depositPesewas: 395_000, balancePesewas: 0, balanceDueDate: null })
  })
  it('refuses a new price with a stop that has none, unless the price is kept', () => {
    expect(moveMoney({ ...base, newEnginePesewas: null }).ok).toBe(false)
    expect(moveMoney({ ...base, newEnginePesewas: null, keepPrice: true }).ok).toBe(true)
  })
  it('a quote keeps its prices and can\'t be paid after its new day', () => {
    const m = moveMoney({ ...base, status: 'quoted', keepPrice: true, netPaidPesewas: 0, quoteValidUntil: '2027-03-01', newDate: '2027-02-20' })
    expect(m).toMatchObject({ ok: true, status: 'quoted', quoteValidUntil: '2027-02-20', totalPesewas: 395_000 })
  })
  it('a request has no total and stays a request', () => {
    expect(moveMoney({ ...base, status: 'requested', keepPrice: true, totalPesewas: null, netPaidPesewas: 0 })).toMatchObject({ ok: true, status: 'requested', totalPesewas: null, depositPesewas: null })
  })
})

describe('what a stay\'s partner is paid once it moved (#835, D364)', () => {
  const weekend = [{ rate: 'weekday', nights: 1 }, { rate: 'weekend', nights: 2 }]
  // One room, a weekday night at GH₵600 and two weekend nights at GH₵750: GH₵2,100
  const mixed = { priceBasis: 'night', units: 3, unitNetPesewas: 70_000, netPesewas: 210_000, nightRates: weekend }
  const catalogue = { unitNetPesewas: 80_000, netPesewas: 480_000 }
  it('pays for the rooms it has now, at the rate it was booked at, when the nights are the same kinds', () => {
    expect(netAfterMove(mixed, { units: 6, nightRates: weekend }, catalogue)).toEqual({ netPesewas: 420_000 })
    expect(netAfterMove(mixed, { units: 3, nightRates: weekend }, catalogue)).toEqual({ netPesewas: 210_000 })
  })
  it('pays each night at its own rate when the nights are other ones', () => {
    // Three weekday nights: GH₵600 a night, no total to keep
    expect(netAfterMove(mixed, { units: 3 }, { unitNetPesewas: 60_000, netPesewas: null })).toEqual({ unitNetPesewas: 60_000, netPesewas: null })
    // Weekday nights moved onto a weekend: the old rate would underpay
    expect(netAfterMove({ ...mixed, unitNetPesewas: 60_000, netPesewas: null, nightRates: null }, { units: 3, nightRates: weekend }, { unitNetPesewas: 70_000, netPesewas: 210_000 })).toEqual({ unitNetPesewas: 70_000, netPesewas: 210_000 })
  })
  it('keeps the rate a stay was booked at when every night costs the same, whatever the catalogue says now (D145)', () => {
    expect(netAfterMove({ ...mixed, unitNetPesewas: 60_000, netPesewas: null, nightRates: null }, { units: 6 }, { unitNetPesewas: 99_000, netPesewas: null })).toEqual({})
  })
  it('never keeps the old total for other nights: with a rate missing, the average it was booked at', () => {
    expect(netAfterMove(mixed, { units: 6, nightRates: [{ rate: 'peak', nights: 3 }] }, { unitNetPesewas: null, netPesewas: null })).toEqual({ netPesewas: null })
  })
  it('leaves other stops, and the host\'s own, alone', () => {
    expect(netAfterMove({ ...mixed, priceBasis: 'car', netPesewas: null }, { units: 2 }, catalogue)).toEqual({})
    expect(netAfterMove({ ...mixed, unitNetPesewas: null, netPesewas: null }, { units: 6, nightRates: weekend }, null)).toEqual({})
  })
})
