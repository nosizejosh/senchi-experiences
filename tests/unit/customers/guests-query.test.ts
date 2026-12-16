import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'
import { guestFromRow, guestsQuery } from '../../../layers/customers/server/utils/guestsQuery'

const render = (q?: string, page?: number) => new PgDialect().sqlToQuery(guestsQuery('11111111-1111-1111-1111-111111111111', { q, page }, '2026-12-15'))

describe('the guests query (#424, D139)', () => {
  it('sends the host and the search words as parameters, never in the SQL text', () => {
    const { sql, params } = render("o'brien'; drop table booking; --")
    expect(sql).not.toContain('brien')
    expect(params).toContain("o'brien'; drop table booking; --")
    expect(params).toContain('11111111-1111-1111-1111-111111111111')
    expect(sql).toContain('b.organization_id = $1')
  })

  it('pages 25 at a time and clamps the page', () => {
    expect(render('', 3).params.slice(-2)).toEqual([25, 50])
    expect(render('', 9999).params.at(-1)).toBe(399 * 25)
    expect(render('', -4).params.at(-1)).toBe(0)
  })

  it('leaves expired holds out and joins an email-only booking to its phone guest', () => {
    const { sql } = render()
    expect(sql).toContain("b.status <> 'expired'")
    expect(sql).toContain('phone_by_email')
  })

  it('shows the next day asked for only when there is no booked trip ahead', () => {
    const row = { key: 'p:+233241234567', name: 'Ama', phone: '+233241234567', email: null, bookings: '2', booked: '1', booked_pesewas: '41100', paid_pesewas: '20000', next_trip: '2027-01-09', last_trip: null, next_asked: '2027-02-01', last_booked_at: '2026-12-01T10:00:00Z' }
    expect(guestFromRow(row)).toMatchObject({ bookings: 2, bookedPesewas: 41100, paidPesewas: 20000, nextTrip: '2027-01-09', nextAsked: null })
    expect(guestFromRow({ ...row, next_trip: null }).nextAsked).toBe('2027-02-01')
  })
})
