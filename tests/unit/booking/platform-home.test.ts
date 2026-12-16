/**
 * 82Brands Home's margin (#524, D188). Expected values are written out, not
 * recomputed with the code under test.
 */
import { describe, expect, it } from 'vitest'
import { bookingMarginPesewas, lineMarginPesewas, type MarginLine } from '../../../layers/booking/shared/utils/platformHome'

const partnerStop: MarginLine = { supplierOrganizationId: 'p1', status: 'accepted', units: 4, amountPesewas: 120_000, unitNetPesewas: 22_000 }

describe('margin on a stop', () => {
  it('is the guest price less the partner net for every unit', () => {
    // GH₵1,200 paid, 4 × GH₵220 to the partner: GH₵320 kept
    expect(lineMarginPesewas(partnerStop)).toBe(32_000)
  })

  it("is nothing on a host's own product", () => {
    expect(lineMarginPesewas({ ...partnerStop, supplierOrganizationId: null })).toBe(0)
  })

  it('is nothing for a stop booked before partner rates were copied, or one with no price yet', () => {
    expect(lineMarginPesewas({ ...partnerStop, unitNetPesewas: null })).toBe(0)
    expect(lineMarginPesewas({ ...partnerStop, amountPesewas: null })).toBe(0)
    expect(lineMarginPesewas({ ...partnerStop, units: null })).toBe(0)
  })

  it('is nothing for a stop that fell through', () => {
    for (const status of ['declined', 'cancelled', 'to_price']) expect(lineMarginPesewas({ ...partnerStop, status })).toBe(0)
  })

  it('is never negative, even when a net rate is above the price', () => {
    expect(lineMarginPesewas({ ...partnerStop, unitNetPesewas: 40_000 })).toBe(0)
  })
})

describe('margin on a booking', () => {
  const own: MarginLine = { supplierOrganizationId: null, status: 'accepted', units: 2, amountPesewas: 150_000, unitNetPesewas: null }

  it('adds the partner stops and leaves the host’s own out', () => {
    expect(bookingMarginPesewas('paid', [partnerStop, own, { ...partnerStop, units: 1, amountPesewas: 30_000, unitNetPesewas: 20_000 }])).toBe(42_000)
  })

  it('is nothing once the booking is cancelled, refunded or let go', () => {
    for (const status of ['cancelled', 'refunded', 'expired']) expect(bookingMarginPesewas(status, [partnerStop])).toBe(0)
  })

  it('takes the offer code off: it comes out of 82Brands’ margin, not the partner’s rate', () => {
    // GH₵320 on the stop, GH₵100 off for the guest: GH₵220 kept
    expect(bookingMarginPesewas('paid', [partnerStop], 10_000)).toBe(22_000)
  })

  it('can go below zero: a code on a stay of the host’s own earns no margin to take it from', () => {
    const own: MarginLine = { supplierOrganizationId: null, status: 'accepted', units: 1, amountPesewas: 60_000, unitNetPesewas: null }
    expect(bookingMarginPesewas('paid', [own], 5_000)).toBe(-5_000)
  })

  it('is nothing with no stops', () => {
    expect(bookingMarginPesewas('paid', [])).toBe(0)
  })
})
