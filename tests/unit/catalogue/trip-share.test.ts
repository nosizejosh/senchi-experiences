/**
 * Taking a plan off the site (#96): the share link, the calendar file and
 * directions. Layouts come from the real layoutDay.
 */
import { describe, expect, it } from 'vitest'
import { layoutDay } from '../../../layers/catalogue/shared/utils/dayLayout'
import { mapsLink, phoneMaps } from '../../../layers/catalogue/shared/utils/maps'
import { buildIcs, calendarEvents, planShareUrl, readPlanLink } from '../../../layers/catalogue/shared/utils/tripShare'
import { DAY_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'

// These days are laid out around a 90-minute drive, so their times stay round; the site's own default is held to the travel estimate in trip-place.test.ts (D470)
DAY_DEFAULTS.driveMinutes = 90

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

const dayOut = layoutDay([
  { product: 'transfer-accra-return', label: 'Return transfer from Accra', kind: 'transfer', durationMinutes: null },
  { product: 'dodi-island-cruise', label: 'Island cruise on the Volta', kind: 'experience', durationMinutes: 300 },
  { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: 90 }
])
const trip = layoutDay([
  { product: 'transfer-accra-return', label: 'Return transfer from Accra', kind: 'transfer', durationMinutes: null },
  { product: 'afrikiko-riverside-dinner', label: 'Riverside dinner', kind: 'meal', durationMinutes: 90 },
  { product: 'senchi-f2', label: 'F2, a flat for two', kind: 'stay_night', durationMinutes: null },
  { product: 'dodi-island-cruise', label: 'Island cruise on the Volta', kind: 'experience', durationMinutes: 300, day: 1 }
], { nights: 2 })

describe('calendarEvents', () => {
  it('a day out: the pick-up, the drives and each stop at its time', () => {
    expect(calendarEvents(dayOut, '2026-12-12', { places: { 'dodi-island-cruise': 'Akosombo port' } })).toEqual([
      { date: '2026-12-12', start: '07:00', end: '07:15', title: 'Pick-up: Return transfer from Accra', location: null },
      { date: '2026-12-12', start: '07:00', end: '08:30', title: 'On the road: About 1 h 30 on the Akosombo road' },
      { date: '2026-12-12', start: '09:00', end: '14:00', title: 'Island cruise on the Volta', location: 'Akosombo port' },
      { date: '2026-12-12', start: '14:30', end: '16:00', title: 'Riverside lunch', location: null },
      { date: '2026-12-12', start: '17:00', end: '18:30', title: 'Drive back to Accra' }
    ])
  })
  it('a trip: the stay runs from check-in to check-out, later days on their dates', () => {
    const ev = calendarEvents(trip, '2026-12-12', { nights: 2 })
    expect(ev.find(e => e.title === 'F2, a flat for two')).toEqual({ date: '2026-12-12', start: '20:15', end: '11:00', endDate: '2026-12-14', title: 'F2, a flat for two', location: null })
    expect(ev.find(e => e.title === 'Island cruise on the Volta')).toMatchObject({ date: '2026-12-13', start: '09:00', end: '14:00' })
    expect(ev.at(-1)).toEqual({ date: '2026-12-14', start: '11:00', end: '12:30', title: 'Check out and drive back to Accra' })
  })
})

describe('buildIcs', () => {
  const ics = buildIcs(calendarEvents(dayOut, '2026-12-12'), { name: 'Lake day-out, Sat 12 Dec', brand: BRAND, uid: 'lake-day-out-2026-12-12', url: 'https://senchi.example/plan/lake-day-out?with=dodi-island-cruise', note: 'Times are my suggestions; each partner confirms theirs.', now: new Date('2026-12-04T08:00:00Z') })
  const lines = ics.split('\r\n')
  it('is a calendar with one event per item, in Ghana time (UTC)', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(lines.filter(l => l === 'BEGIN:VEVENT')).toHaveLength(5)
    expect(lines).toContain('DTSTART:20261212T090000Z')
    expect(lines).toContain('DTEND:20261212T140000Z')
    expect(lines).toContain('UID:lake-day-out-2026-12-12-3@senchi')
    expect(lines).toContain('DTSTAMP:20261204T080000Z')
  })
  it('escapes commas and semicolons, and folds long lines at 75 octets', () => {
    expect(lines).toContain('X-WR-CALNAME:Lake day-out\\, Sat 12 Dec')
    expect(ics.replace(/\r\n /g, '')).toContain('DESCRIPTION:Times are my suggestions\\; each partner confirms theirs.\\nhttp')
    for (const l of lines) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75)
    expect(lines.some(l => l.startsWith(' '))).toBe(true)
  })
  it('folds by characters, never splitting the cedi sign', () => {
    const long = buildIcs([{ date: '2026-12-12', start: '09:00', end: '10:00', title: `GH₵ ${'₵'.repeat(60)}` }], { name: 'x', brand: BRAND, uid: 'u' })
    expect(long).not.toContain('�')
    expect(long.split('\r\n').filter(l => l.startsWith('SUMMARY') || l.startsWith(' ')).map(l => l.replace(/^ /, '')).join('')).toBe(`SUMMARY:GH₵ ${'₵'.repeat(60)}`)
  })
})

describe('planShareUrl and mapsLink', () => {
  it('names the stops by slug, a stay as the stay, later days with @day', () => {
    expect(planShareUrl('https://senchi.example/', 'romantic-weekend', [
      { product: 'afrikiko-riverside-dinner', kind: 'meal' },
      { product: 'senchi-f2', kind: 'stay_night' },
      { product: 'dodi-island-cruise', kind: 'experience', day: 1 }
    ], { date: '2026-12-12', guests: 2, nights: 2 })).toBe('https://senchi.example/plan/romantic-weekend?stay=senchi-f2&with=afrikiko-riverside-dinner%2Cdodi-island-cruise%401&date=2026-12-12&guests=2&nights=2')
    expect(planShareUrl('https://senchi.example', 'lake-day-out', [{ product: 'dodi-island-cruise' }], { date: '2026-12-12', guests: 4, nights: 1 })).toBe('https://senchi.example/plan/lake-day-out?with=dodi-island-cruise&date=2026-12-12&guests=4')
  })
  it('directions to a place in Ghana', () => {
    expect(mapsLink('Akosombo port')).toBe('https://www.google.com/maps/search/?api=1&query=Akosombo%20port%2C%20Ghana')
    expect(mapsLink('Senchi, Ghana')).toBe('https://www.google.com/maps/search/?api=1&query=Senchi%2C%20Ghana')
  })
  it('with a pin, to the pin and never to the words (#1307)', () => {
    const pin = { lat: 6.20361, lng: 0.08912 }
    expect(mapsLink('Near the gorge', pin)).toBe('https://www.google.com/maps/dir/?api=1&destination=6.20361,0.08912')
    expect(phoneMaps(pin, 'Gorge Walks (the gate)', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/139')).toBe('geo:6.20361,0.08912?q=6.20361,0.08912(Gorge%20Walks%20the%20gate)')
    expect(phoneMaps(pin, 'The gate', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)')).toBe('https://maps.apple.com/?daddr=6.20361,0.08912&q=The%20gate')
    // A laptop, and a page opened inside another app, which can't hand a geo: address on
    expect([phoneMaps(pin, 'x', 'Mozilla/5.0 (Windows NT 10.0)'), phoneMaps(pin, 'x', 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UP1A; wv) Chrome/139')]).toEqual([null, null])
  })
})

describe('readPlanLink (#808): the address a shared plan opens from', () => {
  const read = (url: string) => readPlanLink(Object.fromEntries(new URL(url).searchParams))
  it('reads back what planShareUrl writes', () => {
    const url = planShareUrl('https://x.test', 'lake-day-out', [
      { product: 'transfer-accra-return', kind: 'transfer' },
      { product: 'senchi-f2', kind: 'stay_night' },
      { product: 'dodi-island-cruise', day: 1, kind: 'experience' }
    ], { date: '2026-12-12', guests: 4, nights: 2 })
    expect(read(url)).toEqual({ stay: 'senchi-f2', stops: [{ product: 'transfer-accra-return', day: 0 }, { product: 'dodi-island-cruise', day: 1 }], date: '2026-12-12', guests: 4, nights: 2 })
  })
  it('names no stop: not a plan link, so the occasion opens as it is or as saved', () => {
    expect(readPlanLink({})).toBeNull()
    expect(readPlanLink({ chat: '1', date: '2026-12-12' })).toBeNull()
    expect(readPlanLink({ stay: '../admin' })).toBeNull()
  })
  it('drops what is not a slug, a repeat and anything past ten, and numbers that are not numbers', () => {
    const l = readPlanLink({ with: `a cruise,lunch,lunch@2,<b>,${Array.from({ length: 12 }, (_, i) => `stop-${i}`).join()}`, guests: '4x', nights: '-1' })!
    expect(l.stops[0]).toEqual({ product: 'lunch', day: 2 })
    expect(l.stops).toHaveLength(9)
    expect([l.guests, l.nights, l.date]).toEqual([null, null, null])
  })
})
