import { describe, expect, it } from 'vitest'
import { buildCalendar, CalendarError, parseCalendar, runsOf } from '../../../layers/booking/shared/utils/ical'
import { CHANNEL_DEFAULTS, CHANNEL_RULES, channelAlertMessage, channelUrlProblem, clashWords, isEcho, nightKind, nightsOf } from '../../../layers/booking/shared/utils/channels'
import { findClashes, type ClashStay, type StayRow } from '../../../layers/booking/shared/utils/stayClash'
import { emptySpace, spaceKey, takenOn, takeNights } from '../../../layers/booking/shared/utils/staySpace'

const cal = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events.flatMap(e => ['BEGIN:VEVENT', ...e.split('\n'), 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n')

describe('reading a channel\'s calendar (#65, D316)', () => {
  it('reads Airbnb\'s and Booking.com\'s events as nights, the day of leaving free', () => {
    const e = parseCalendar(cal('DTSTART;VALUE=DATE:20280407\nDTEND;VALUE=DATE:20280409\nSUMMARY:Reserved\nUID:a@airbnb.com', 'DTSTART;VALUE=DATE:20280410\nDTEND;VALUE=DATE:20280411\nSUMMARY:CLOSED - Not available'))
    expect(e).toEqual([{ startsOn: '2028-04-07', endsOn: '2028-04-09', summary: 'Reserved' }, { startsOn: '2028-04-10', endsOn: '2028-04-11', summary: 'CLOSED - Not available' }])
    expect([...nightsOf('airbnb', e, '2028-04-01')].map(([d, n]) => [d, n.kind, n.eventOn])).toEqual([['2028-04-07', 'booking', '2028-04-07'], ['2028-04-08', 'booking', '2028-04-07'], ['2028-04-10', 'closed', '2028-04-10']])
  })
  it('joins folded lines, takes any line ending, and leaves out cancelled events and alarms', () => {
    const text = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DA\n TE:20280407\nDTEND:20280408\nBEGIN:VALARM\nDURATION:PT15M\nTRIGGER:-PT30M\nEND:VALARM\nSUMMARY:Reserved\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:20280501\nSTATUS:CANCELLED\nEND:VEVENT\nEND:VCALENDAR\n'
    expect(parseCalendar(text)).toEqual([{ startsOn: '2028-04-07', endsOn: '2028-04-08', summary: 'Reserved' }])
  })
  it('takes a night for an event with a time, no end, or a length', () => {
    expect(parseCalendar(cal('DTSTART;TZID="Africa/Accra":20280407T140000\nDTEND;TZID="Africa/Accra":20280408T110000'))[0]).toMatchObject({ startsOn: '2028-04-07', endsOn: '2028-04-08' })
    expect(parseCalendar(cal('DTSTART:20280407T100000Z\nDTEND:20280407T120000Z'))[0]).toMatchObject({ endsOn: '2028-04-08' })
    expect(parseCalendar(cal('DTSTART;VALUE=DATE:20280407'))[0]).toMatchObject({ endsOn: '2028-04-08' })
    expect(parseCalendar(cal('DTSTART;VALUE=DATE:20280407\nDURATION:P1W'))[0]).toMatchObject({ endsOn: '2028-04-14' })
  })
  it('an empty calendar is empty; anything it can\'t read whole is an error, never empty', () => {
    expect(parseCalendar(cal())).toEqual([])
    for (const bad of ['', '<!doctype html><title>Sign in</title>', cal('DTSTART;VALUE=DATE:20280407').replace(/\r\nEND:VCALENDAR$/, ''), cal('SUMMARY:Reserved'), cal('DTSTART:20280230'), cal('DTSTART:20280409\nDTEND:20280407'), cal('DTSTART:20280407\nRRULE:FREQ=WEEKLY'), 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20280407\nEND:VCALENDAR']) {
      expect(() => parseCalendar(bad), bad.slice(0, 60)).toThrow(CalendarError)
    }
  })
  it('keeps nights from today to two years ahead, a booking over a closed date', () => {
    const n = nightsOf('airbnb', [{ startsOn: '2028-03-30', endsOn: '2028-04-02', summary: 'Airbnb (Not available)' }, { startsOn: '2028-04-01', endsOn: '2028-04-02', summary: 'Reserved' }, { startsOn: '2029-01-01', endsOn: '2099-01-01', summary: 'Airbnb (Not available)' }], '2028-04-01')
    expect(n.get('2028-03-31')).toBeUndefined()
    expect(n.get('2028-04-01')?.kind).toBe('booking')
    expect(n.size).toBeLessThan(740)
  })
  it('knows a booking from a closed date only where the channel says', () => {
    expect([nightKind('airbnb', 'Reserved'), nightKind('airbnb', 'Airbnb (Not available)'), nightKind('booking', 'CLOSED - Not available'), nightKind('booking', 'Reserved'), nightKind('other', 'Reserved - Ama'), nightKind('other', 'Blocked')]).toEqual(['booking', 'closed', 'unclear', 'unclear', 'booking', 'unclear'])
  })
})

describe('the calendar we give a channel', () => {
  it('writes nights in a row as one event, with dates and nothing else', () => {
    expect(runsOf(['2028-04-09', '2028-04-07', '2028-04-08', '2028-04-30'])).toEqual([{ startsOn: '2028-04-07', endsOn: '2028-04-10' }, { startsOn: '2028-04-30', endsOn: '2028-05-01' }])
    const text = buildCalendar(['2028-04-07', '2028-04-08'], { uid: 'feed', host: 'example.com', now: new Date('2028-01-01T10:00:00Z'), brand: { name: 'Show Up And Go' } })
    expect(text).toBe('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//82Brands//Show Up And Go//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nBEGIN:VEVENT\r\nUID:20280407-feed@example.com\r\nDTSTAMP:20280101T100000Z\r\nDTSTART;VALUE=DATE:20280407\r\nDTEND;VALUE=DATE:20280409\r\nSUMMARY:Not available\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')
    expect(parseCalendar(text)).toEqual([{ startsOn: '2028-04-07', endsOn: '2028-04-09', summary: 'Not available' }])
  })
})

describe('links a host may paste', () => {
  it('takes each channel\'s own site and refuses the rest', () => {
    expect(channelUrlProblem('airbnb', 'https://www.airbnb.com/calendar/ical/1.ics?s=x')).toBeNull()
    expect(channelUrlProblem('airbnb', 'https://www.airbnb.co.uk/calendar/ical/1.ics')).toBeNull()
    expect(channelUrlProblem('booking', 'https://ical.booking.com/v1/export?t=x')).toBeNull()
    expect(channelUrlProblem('other', 'webcal://calendar.example.com/a.ics')).toBeNull()
    for (const [c, u] of [['airbnb', 'https://airbnb.com.evil.example/a.ics'], ['airbnb', 'https://notairbnb.com/a.ics'], ['booking', 'https://booking.com.evil.example/'], ['other', 'http://example.com/a.ics'], ['other', 'https://127.0.0.1/a'], ['other', 'https://[::1]/a'], ['other', 'https://localhost/a'], ['other', 'https://a:b@example.com/'], ['other', 'https://example.com:8080/'], ['other', 'file:///etc/passwd'], ['other', 'calendar']] as const) expect(channelUrlProblem(c, u), u).toBeTruthy()
  })
  it('takes the stand-in only when there is one', () => {
    expect(channelUrlProblem('airbnb', 'http://localhost:4013/a.ics')).toBeTruthy()
    expect(channelUrlProblem('airbnb', 'http://localhost:4013/a.ics', 'http://localhost:4013')).toBeNull()
  })
})

describe('our own calendar coming back', () => {
  const at = (h: number) => new Date(Date.UTC(2028, 3, 1, h))
  const night = (h: number, kind: 'unclear' | 'closed' | 'booking' = 'unclear') => ({ kind, firstSeenAt: at(h) })
  it('is an echo when we said so first, and still do, however long ago', () => {
    expect(isEcho(night(10), { firstServedAt: at(9), droppedAt: null }, at(100))).toBe(true)
    expect(isEcho(night(10, 'closed'), { firstServedAt: at(9), droppedAt: null }, at(100))).toBe(true)
  })
  it('isn\'t when they had it first, or say it is a booking, or we never said it', () => {
    expect(isEcho(night(8), { firstServedAt: at(9), droppedAt: null }, at(12))).toBe(false)
    expect(isEcho(night(10, 'booking'), { firstServedAt: at(9), droppedAt: null }, at(12))).toBe(false)
    expect(isEcho(night(10), null, at(12))).toBe(false)
  })
  it('once we free it, only until a read that gave them time to catch up: they may have sold it since', () => {
    const served = { firstServedAt: at(9), droppedAt: at(20) }
    const minutes = (m: number) => new Date(at(20).getTime() + m * 60_000)
    expect([isEcho(night(10), served, minutes(-5)), isEcho(night(10), served, minutes(9)), isEcho(night(10), served, minutes(10)), isEcho(night(21), served, minutes(1))]).toEqual([true, true, false, false])
  })
})

describe('nights sold twice', () => {
  const stays: ClashStay[] = [{ id: 'f5', organizationId: 'h', name: 'F5', whole: null }, { id: 'a', organizationId: 'h', name: 'F5a', whole: 'f5' }, { id: 'b', organizationId: 'h', name: 'F5b', whole: 'f5' }, { id: 'f2', organizationId: 'h', name: 'F2', whole: null }]
  const here = (productId: string, code: string, date = '2028-04-07', capacity = 1): StayRow => ({ productId, date, capacity, rooms: 1, via: 'here', code })
  const there = (productId: string, via: 'airbnb' | 'booking' = 'airbnb', date = '2028-04-07'): StayRow => ({ productId, date, capacity: null, rooms: 1, via, channelName: via === 'airbnb' ? 'Airbnb' : 'Booking.com' })
  const of = (rows: StayRow[]) => findClashes(stays, rows).map(c => [c.productId, c.onDate, clashWords(c.parties)])
  it('finds none where the rooms fit', () => {
    expect(of([here('f2', 'S1'), here('a', 'S2'), there('b'), here('f5', 'S3', '2028-04-08')])).toEqual([])
    expect(of([here('f2', 'S1', '2028-04-07', 2), here('f2', 'S2', '2028-04-07', 2)])).toEqual([])
    // Closed here, sold there: one party, one room
    expect(of([there('f2')])).toEqual([])
  })
  it('finds a booking here and one there, and two here', () => {
    expect(of([here('f2', 'S1'), there('f2', 'booking')])).toEqual([['f2', '2028-04-07', 'S1 in F2 and Booking.com in F2']])
    expect(of([here('f2', 'S1'), here('f2', 'S2')])).toEqual([['f2', '2028-04-07', 'S1 in F2 and S2 in F2']])
  })
  it('finds the whole and a part once, under the whole, with everyone in it', () => {
    expect(of([here('f5', 'S1'), there('a'), here('b', 'S2')])).toEqual([['f5', '2028-04-07', 'S1 in F5, Airbnb in F5a and S2 in F5b']])
  })
  it('a studio sold twice doesn\'t name the other studio', () => {
    expect(of([here('a', 'S1'), there('a'), here('b', 'S2')])).toEqual([['f5', '2028-04-07', 'S1 in F5a and Airbnb in F5a']])
  })
})

describe('a stay closed by hand on a channel', () => {
  it('stops that stay alone, never its kin', () => {
    const s = emptySpace()
    s.kin.set('f5', { whole: null, parts: ['a'] })
    s.kin.set('a', { whole: 'f5', parts: [] })
    s.closed = new Map([[spaceKey('a', '2028-04-07'), 1]])
    expect([takenOn(s, 'a', '2028-04-07'), takenOn(s, 'f5', '2028-04-07')]).toEqual([1, 0])
    expect(takenOn(takeNights(s, 'f5', ['2028-04-08'], 1), 'a', '2028-04-07')).toBe(1)
  })
})

describe('what the host is told', () => {
  it('says who is where, what to check, and no guest', () => {
    const m = channelAlertMessage({ name: 'Senchi Retreat', slug: 'senchi' }, [{ stay: 'F2', date: '2028-04-07', parties: [{ productId: 'f2', name: 'F2', via: 'here', code: 'SNCH-7KQ2MD' }, { productId: 'f2', name: 'F2', via: 'booking', channelName: 'Booking.com' }] }], [{ stay: 'F3', channel: 'Airbnb', what: 'unread', since: '10:00 on Fri 7 Apr' }], 'https://example.com', d => d)
    expect(m.subject).toBe('A night has been sold twice · Senchi Retreat')
    expect(m.text).toContain('- 2028-04-07, F2: SNCH-7KQ2MD in F2 and Booking.com in F2')
    expect(m.text).toContain('Booking.com doesn\'t say whether')
    expect(m.text).toContain('- F3: Airbnb\'s calendar hasn\'t been read since 10:00 on Fri 7 Apr.')
    expect(m.text).toContain('https://example.com/admin/senchi/catalogue')
  })
  it('starts from values inside their bounds', () => {
    for (const f of CHANNEL_RULES.fields) {
      if (f.kind !== 'number') continue
      const v = CHANNEL_DEFAULTS[f.key]!
      expect(v >= f.min && v <= f.max, f.key).toBe(true)
    }
  })
})
