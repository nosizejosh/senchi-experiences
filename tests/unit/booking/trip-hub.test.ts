/** The trip hub (#114): the countdown, Next up, calendar events */
import { describe, expect, it } from 'vitest'
import { AFTER, countdownWords, dueWords, nextUp, partnerByWords, statusWords } from '../../../layers/booking/shared/utils/guestBooking'
import { tripEvents } from '../../../layers/booking/shared/utils/tripCard'

const T = '2027-03-01'
const meet = { time: '08:45', place: 'Akosombo port', pickup: false }

describe('countdownWords', () => {
  it('counts down to the day', () => {
    expect(countdownWords('2027-03-13', T)).toBe('In 12 days')
    expect(countdownWords('2027-03-02', T)).toBe('Tomorrow')
    expect(countdownWords(T, T)).toBe('Today')
    expect(countdownWords('2027-02-28', T)).toBeNull()
  })
})

describe('nextUp', () => {
  const base = { today: T, tripDate: '2027-03-13' }
  it('asks to pay while places are held, and says when they were let go', () => {
    expect(nextUp({ ...base, status: 'awaiting_payment', holdLeft: '12:40', payNow: 'GH₵1,449' })).toEqual({ title: 'Pay GH₵1,449 to keep your places', line: 'They\'re held for 12:40, then go back on sale.', action: 'pay' })
    expect(nextUp({ ...base, status: 'awaiting_payment', holdLeft: null }).action).toBe('plan-again')
    expect(nextUp({ ...base, status: 'awaiting_payment', checking: true }).title).toBe('Checking your payment…')
  })
  it('handles a quote and a request', () => {
    expect(nextUp({ ...base, status: 'quoted', payNow: 'GH₵5,000', dueWords: 'Mon 8 Mar' }).title).toBe('Pay GH₵5,000 by Mon 8 Mar to book it')
    expect(nextUp({ ...base, status: 'requested' })).toMatchObject({ title: 'Your host is pricing it', action: null })
    expect(nextUp({ ...base, status: 'awaiting_partner' }).title).toBe('The partner is confirming')
    // #658: the stop's own deadline when there is one, else the usual window
    expect(dueWords('2026-12-26T14:30:00.000Z')).toBe('Sat 26 Dec, 14:30')
    expect(dueWords('2027-01-04T07:05:00Z')).toBe('Mon 4 Jan, 07:05')
    expect(nextUp({ ...base, status: 'awaiting_partner', partnerBy: partnerByWords([{ label: 'Lunch', partnerDueAt: '2026-12-26T14:30:00.000Z' }]) }).line).toBe('By Sat 26 Dec, 14:30. If they can\'t take you, you get every pesewa back.')
    expect(nextUp({ ...base, status: 'awaiting_partner', partnerWindow: 'within 2 hours between 7am and 8pm, otherwise by 10am the next day' }).line).toBe('Usually within 2 hours between 7am and 8pm, otherwise by 10am the next day. If they can\'t take you, you get every pesewa back.')
  })
  it('asks for the rest, then says where to meet', () => {
    expect(nextUp({ ...base, status: 'confirmed', left: 'GH₵3,381', total: 'GH₵4,830', dueWords: 'Sat 6 Mar', meet })).toEqual({ title: 'Pay the rest by Sat 6 Mar', line: 'GH₵3,381 left of GH₵4,830.', action: 'pay' })
    expect(nextUp({ ...base, status: 'paid', meet })).toEqual({ title: 'Meet 08:45 at Akosombo port', line: 'Everything is paid.', action: 'directions' })
    expect(nextUp({ ...base, status: 'paid', meet: { time: '07:00', place: null, pickup: true } })).toEqual({ title: 'Pick-up at 07:00', line: 'Your driver collects you in Accra.', action: null })
    expect(nextUp({ ...base, status: 'confirmed', left: null, meet: null }).title).toBe('You\'re all set')
  })
  it('a split booking whose booker has paid her part: no "Pay GH₵0", and no Pay (#600)', () => {
    expect(nextUp({ ...base, status: 'awaiting_payment', holdLeft: '23:10', payNow: 'GH₵0', splitPaid: true })).toEqual({ title: 'You\'ve paid your part', line: 'The others have 23:10 to pay theirs. If they don\'t, the places go and you get yours back.', action: null })
    expect(nextUp({ ...base, status: 'quoted', payNow: 'GH₵0', dueWords: 'Mon 8 Mar', splitPaid: true })).toEqual({ title: 'You\'ve paid your part', line: 'The others pay theirs by Mon 8 Mar. If they don\'t, the quote ends and you get yours back.', action: null })
    expect(nextUp({ ...base, status: 'confirmed', left: null, dueWords: 'Sat 6 Mar', meet, splitPaid: true })).toEqual({ title: 'You\'ve paid your part', line: 'You\'re booked. The others pay the rest of theirs by Sat 6 Mar.', action: null })
    // Her own rest after a deposit split: the line is hers, with no group total beside it
    expect(nextUp({ ...base, status: 'confirmed', left: 'GH₵274', total: null, dueWords: 'Sat 6 Mar', meet })).toEqual({ title: 'Pay the rest by Sat 6 Mar', line: 'GH₵274 left.', action: 'pay' })
    // On the day, the day comes first
    expect(nextUp({ ...base, today: '2027-03-13', status: 'confirmed', meet, splitPaid: true }).title).toBe('Today: meet 08:45 at Akosombo port')
  })
  it('follows the day itself and after', () => {
    expect(nextUp({ ...base, today: '2027-03-13', status: 'paid', meet }).title).toBe('Today: meet 08:45 at Akosombo port')
    expect(nextUp({ ...base, today: '2027-03-14', status: 'paid', meet }).action).toBe('plan-another')
    expect(nextUp({ ...base, status: 'completed' }).title).toBe('Hope you loved it')
    expect(nextUp({ ...base, status: 'expired', paidAny: true })).toMatchObject({ title: 'Your places were let go', action: 'plan-again' })
  })
  it('after a funeral, and on its day, nobody is asked if they loved it or shown the next one (#903)', () => {
    const quiet = { ...base, quiet: true, meet }
    for (const o of [{ ...quiet, today: '2027-03-14', status: 'paid' }, { ...quiet, status: 'completed' }]) {
      const n = nextUp(o)
      expect(n).toEqual({ title: 'Your trip has ended', line: 'What was booked and paid stays on this page, if you need it.', action: null })
    }
    expect(statusWords('completed', { quiet: true }).headline).toBe('Your trip has ended')
    expect(nextUp({ ...quiet, today: '2027-03-13', status: 'paid' })).toEqual({ title: 'Today: meet 08:45 at Akosombo port', line: 'Everything is arranged.', action: 'directions' })
    for (const words of [...Object.values(AFTER.quiet), nextUp({ ...quiet, today: '2027-03-13', status: 'paid' }).line]) expect(words).not.toMatch(/love|enjoy|wonderful|thank|next one/i)
  })
})

describe('tripEvents', () => {
  it('makes an hour per stop and a quarter for a pick-up', () => {
    expect(tripEvents([
      { product: 'car', time: '07:00', label: 'Pick-up', date: '2027-03-13', day: 0, place: null, transfer: true },
      { product: 'late', time: '23:30', label: 'Late one', date: '2027-03-13', day: 0, place: 'Port', transfer: false }
    ])).toEqual([
      { date: '2027-03-13', start: '07:00', end: '07:15', title: 'Pick-up', location: null },
      { date: '2027-03-13', start: '23:30', end: '23:59', title: 'Late one', location: 'Port' }
    ])
  })
})

describe('partnerByWords: when the partners answer (#677)', () => {
  it('names each stop when their times differ, the soonest first', () => {
    expect(partnerByWords([
      { label: 'Island cruise', partnerDueAt: '2026-12-27T10:00:00.000Z' },
      { label: 'Lunch', partnerDueAt: '2026-12-26T14:30:00.000Z' }
    ])).toBe('Lunch by Sat 26 Dec, 14:30; Island cruise by Sun 27 Dec, 10:00')
  })
  it('says one time once, and nothing without one', () => {
    expect(partnerByWords([{ label: 'A', partnerDueAt: '2026-12-26T14:30:00.000Z' }, { label: 'B', partnerDueAt: '2026-12-26T14:30:20.000Z' }])).toBe('By Sat 26 Dec, 14:30')
    expect(partnerByWords([])).toBeNull()
  })
})
