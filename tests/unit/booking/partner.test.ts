import { describe, expect, it } from 'vitest'
import { partnerDeadline, staysInstant } from '../../../layers/booking/shared/utils/partner'

const at = (s: string) => new Date(`${s}Z`)
const iso = (d: Date) => d.toISOString().slice(0, 16)

describe('when a partner must answer (D8, D80)', () => {
  it('gives 4 hours in the day', () => {
    expect(iso(partnerDeadline(at('2027-01-11T07:00:00')))).toBe('2027-01-11T11:00')
    expect(iso(partnerDeadline(at('2027-01-11T09:30:00')))).toBe('2027-01-11T13:30')
    expect(iso(partnerDeadline(at('2027-01-11T16:00:00')))).toBe('2027-01-11T20:00')
  })

  it('moves to 10:00 next morning when 4 hours would run past 20:00', () => {
    expect(iso(partnerDeadline(at('2027-01-11T16:01:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-11T19:59:00')))).toBe('2027-01-12T10:00')
  })

  it('an ask at night is due at 10:00: the same morning before 07:00, the next one after 20:00', () => {
    expect(iso(partnerDeadline(at('2027-01-11T20:00:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-11T23:45:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-12T02:00:00')))).toBe('2027-01-12T10:00')
    expect(iso(partnerDeadline(at('2027-01-12T06:59:00')))).toBe('2027-01-12T10:00')
  })

  it('crosses month and year ends', () => {
    expect(iso(partnerDeadline(at('2027-12-31T21:00:00')))).toBe('2028-01-01T10:00')
  })
})

describe('the daily instant allotment (D8, D80)', () => {
  it('sells instantly up to the allotment, then asks', () => {
    expect(staysInstant({ allotment: 10, soldInstantToday: 6, quantity: 4, priceBasis: 'per_person' })).toBe(true)
    expect(staysInstant({ allotment: 10, soldInstantToday: 7, quantity: 4, priceBasis: 'per_person' })).toBe(false)
  })

  it('0 means no daily limit, and stays never use it', () => {
    expect(staysInstant({ allotment: 0, soldInstantToday: 500, quantity: 9, priceBasis: 'group' })).toBe(true)
    expect(staysInstant({ allotment: 1, soldInstantToday: 1, quantity: 1, priceBasis: 'night' })).toBe(true)
  })
})
