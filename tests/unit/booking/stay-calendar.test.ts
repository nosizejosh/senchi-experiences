import { describe, expect, it } from 'vitest'
import { joinNights, spanWords, stayRows, type StayCalendarSpan } from '../../../layers/booking/shared/utils/stayCalendar'

const here = (from: string, to: string, code = 'SNCH-A'): StayCalendarSpan => ({ productId: 'f2', from, to, via: 'here', label: 'Ama', code })
const air = (from: string, to: string): StayCalendarSpan => ({ productId: 'f2', from, to, via: 'airbnb', label: 'Airbnb', kind: 'booking' })
const shape = (rows: ReturnType<typeof stayRows>) => rows.map(r => r.map(c => c.span ? `${c.before ? '<' : ''}${c.span.code ?? c.span.label}×${c.nights}${c.after ? '>' : ''}` : c.state ?? '-').join(' '))

describe('the stay calendar (#145, D317)', () => {
  it('joins nights in a row for one party, and keeps two parties and a gap apart', () => {
    const n = (key: string, date: string) => ({ key, date })
    expect(joinNights([n('a', '2028-04-08'), n('a', '2028-04-07'), n('b', '2028-04-09'), n('a', '2028-04-11'), n('a', '2028-04-08')]).map(r => [r.first.key, r.from, r.to]))
      .toEqual([['a', '2028-04-07', '2028-04-09'], ['b', '2028-04-09', '2028-04-10'], ['a', '2028-04-11', '2028-04-12']])
  })
  it('fills every night of the window once, in one row while each has one party', () => {
    const rows = stayRows([air('2028-04-05', '2028-04-07'), here('2028-04-03', '2028-04-05')], { '2028-04-02': 'closed', '2028-04-07': 'shared' }, '2028-04-01', 7)
    expect(shape(rows)).toEqual(['open closed SNCH-A×2 Airbnb×2 shared'])
    expect(rows[0]!.reduce((n, c) => n + c.nights, 0)).toBe(7)
  })
  it('shows a night with two parties as two rows, neither hidden and never read out as open', () => {
    const rows = stayRows([here('2028-04-02', '2028-04-04'), air('2028-04-03', '2028-04-05')], {}, '2028-04-01', 5)
    expect(shape(rows)).toEqual(['open SNCH-A×2 - open', '- - Airbnb×2 -'])
  })
  it('cuts what starts before and goes on after, and leaves out what is outside', () => {
    expect(shape(stayRows([here('2028-03-20', '2028-04-20')], {}, '2028-04-01', 5))).toEqual(['<SNCH-A×5>'])
    expect(shape(stayRows([here('2028-03-20', '2028-04-01'), here('2028-04-06', '2028-04-08')], {}, '2028-04-01', 5))).toEqual(['open open open open open'])
  })
  it('says who and when in words, and what a channel can\'t say', () => {
    const d = (x: string) => x
    expect(spanWords({ ...here('2028-04-02', '2028-04-04'), paying: true }, d)).toBe('Ama, SNCH-A, 2028-04-02 to 2028-04-04, held until they pay')
    expect(spanWords({ ...here('2028-04-02', '2028-04-04'), rooms: 2 }, d)).toBe('Ama, SNCH-A, 2028-04-02 to 2028-04-04, 2 rooms')
    expect(spanWords({ ...air('2028-04-02', '2028-04-03'), label: 'Booking.com', via: 'booking', kind: 'unclear' }, d)).toBe('Booked or closed on Booking.com, 2028-04-02 to 2028-04-03')
  })
})
