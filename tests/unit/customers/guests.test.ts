import { describe, expect, it } from 'vitest'
import { guestGroupKey, guestMatches, guestsFrom, type GuestBookingRow } from '../../../layers/customers/shared/utils/guests'

const row = (o: Partial<GuestBookingRow>): GuestBookingRow => ({ code: 'SNCH-X', status: 'paid', onDate: '2027-01-09', createdAt: '2026-12-01T10:00:00Z', contactName: 'Ama Owusu', contactPhone: '+233241234567', contactEmail: null, totalPesewas: 41100, netPesewas: 41100, ...o })

describe('the host\'s guests, from its bookings (#383, D128)', () => {
  it('keys a guest by phone, else email in small letters, else none', () => {
    expect(guestGroupKey('+233 24 123 4567', 'a@b.com')).toBe('p:+233241234567')
    expect(guestGroupKey(null, ' Ama@Example.com ')).toBe('e:ama@example.com')
    expect(guestGroupKey('024', null)).toBeNull()
    expect(guestGroupKey(null, null)).toBeNull()
  })
  it('puts one person\'s bookings together, with totals, the next trip and the last one', () => {
    const g = guestsFrom([
      row({ code: 'A', status: 'paid', onDate: '2026-11-07', createdAt: '2026-10-01T09:00:00Z', contactName: 'Ama', contactEmail: 'ama@example.com' }),
      row({ code: 'B', status: 'confirmed', onDate: '2027-01-09', createdAt: '2026-12-10T09:00:00Z', contactName: 'Ama Owusu', totalPesewas: 140800, netPesewas: 42240 }),
      row({ code: 'C', status: 'expired', onDate: '2027-02-06', createdAt: '2026-12-12T09:00:00Z', contactName: 'Ama O.' }),
      row({ code: 'D', status: 'cancelled', onDate: '2027-03-06', createdAt: '2026-12-11T09:00:00Z', contactName: 'Ama O', totalPesewas: 26100, netPesewas: 0 }),
      row({ code: 'E', status: 'requested', onDate: '2027-04-10', createdAt: '2026-12-09T09:00:00Z', contactPhone: null, contactEmail: 'Kofi@Example.com', contactName: 'Kofi', totalPesewas: null, netPesewas: 0 })
    ], '2026-12-15')
    expect(g).toEqual([
      { key: 'p:+233241234567', name: 'Ama O', phone: '+233241234567', email: 'ama@example.com', bookings: 3, booked: 2, bookedPesewas: 181900, paidPesewas: 83340, nextTrip: '2027-01-09', lastTrip: '2026-11-07', nextAsked: null, lastBookedAt: '2026-12-11T09:00:00Z', seen: ['ama', 'ama@example.com', 'ama owusu', 'ama o'] },
      { key: 'e:kofi@example.com', name: 'Kofi', phone: null, email: 'Kofi@Example.com', bookings: 1, booked: 0, bookedPesewas: 0, paidPesewas: 0, nextTrip: null, lastTrip: null, nextAsked: '2027-04-10', lastBookedAt: '2026-12-09T09:00:00Z', seen: ['kofi', 'kofi@example.com'] }
    ])
  })
  it('joins a booking with only an email to the phone guest who used that email', () => {
    const g = guestsFrom([
      row({ code: 'A', contactEmail: 'Esi@Example.com', contactName: 'Esi', createdAt: '2026-10-01T09:00:00Z' }),
      row({ code: 'B', contactPhone: null, contactEmail: 'esi@example.com', contactName: 'Esi Boateng', status: 'requested', onDate: '2027-02-06', createdAt: '2026-12-01T09:00:00Z', totalPesewas: null, netPesewas: 0 })
    ], '2026-12-15')
    expect(g.map(x => [x.key, x.name, x.phone, x.bookings, x.booked, x.nextTrip, x.nextAsked])).toEqual([['p:+233241234567', 'Esi Boateng', '+233241234567', 2, 1, '2027-01-09', null]])
  })
  it('keeps an 8-digit international number, as bookings store it', () => {
    expect(guestGroupKey('+44123456', null)).toBe('p:+44123456')
  })
  it('finds a guest by name, email or a phone typed any way', () => {
    const [ama] = guestsFrom([row({})], '2026-12-15')
    expect(guestMatches(ama!, 'owusu')).toBe(true)
    expect(guestMatches(ama!, '024 123 4567')).toBe(true)
    expect(guestMatches(ama!, '+233241234567')).toBe(true)
    expect(guestMatches(ama!, '0244')).toBe(false)
    expect(guestMatches(ama!, 'kofi')).toBe(false)
    // An earlier booking's name finds them too
    const [two] = guestsFrom([row({ contactName: 'Akosua' }), row({ code: 'Y', createdAt: '2026-12-02T10:00:00Z' })], '2026-12-15')
    expect([two!.name, guestMatches(two!, 'akosua')]).toEqual(['Ama Owusu', true])
  })
})
