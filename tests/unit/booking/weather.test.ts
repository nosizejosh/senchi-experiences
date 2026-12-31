import { describe, expect, it } from 'vitest'
import { lineWeather, moveAnswerMessage, moveNotice, moveStaffNotice, parseMetCompact, weatherClashes, weatherCrosses, weatherDue, weatherHoursDuring, weatherWarning, weatherWords, weatherWorst } from '../../../layers/booking/shared/utils/weather'

const BRAND = { name: 'Show Up And Go', short: 'ShowUpGo', tagline: '' }

// A day at Akosombo as MET Norway's compact JSON gives it: dry morning, a storm from 14:00
const hour = (h: number, rain: number, windMs: number, temp = 30) => ({ time: `2027-03-13T${String(h).padStart(2, '0')}:00:00Z`, data: { instant: { details: { wind_speed: windMs, air_temperature: temp } }, next_1_hours: { details: { precipitation_amount: rain } } } })
const met = { properties: { timeseries: [8, 9, 10, 11, 12, 13].map(h => hour(h, 0, 3)).concat([14, 15, 16, 17, 18].map(h => hour(h, 4.2, 10))) } }
const hours = parseMetCompact(met)
const lines = { rainMm: 2, windKmh: 30 }

describe('parseMetCompact', () => {
  it('reads each hour: rain in the next hour, wind from m/s to km/h, temperature', () => {
    expect(hours[0]).toEqual({ at: '2027-03-13T08:00:00.000Z', rainMm: 0, windKmh: 11, tempC: 30 })
    expect(hours.find(h => h.at.startsWith('2027-03-13T14'))).toEqual({ at: '2027-03-13T14:00:00.000Z', rainMm: 4.2, windKmh: 36, tempC: 30 })
  })
  it('gives nothing for something that isn\'t a forecast, and skips bad rows', () => {
    expect(parseMetCompact(null)).toEqual([])
    expect(parseMetCompact({ properties: { timeseries: [{ time: 'x' }, hour(9, 1, 1)] } })).toHaveLength(1)
  })
})

describe('the hours a stop touches, and their worst', () => {
  it('a 5-hour cruise at 14:00 touches 14:00 to 18:00; at 10:00, 10:00 to 14:00', () => {
    expect(weatherHoursDuring(hours, '2027-03-13', '14:00', 300).map(h => h.at.slice(11, 13))).toEqual(['14', '15', '16', '17', '18'])
    expect(weatherHoursDuring(hours, '2027-03-13', '10:00', 300).map(h => h.at.slice(11, 13))).toEqual(['10', '11', '12', '13', '14'])
    expect(weatherHoursDuring(hours, '2027-03-13', '09:30', null).map(h => h.at.slice(11, 13))).toEqual(['09', '10'])
  })
  it('the worst is the most rain and the strongest wind', () => {
    expect(weatherWorst(weatherHoursDuring(hours, '2027-03-13', '10:00', 120))).toEqual({ rainMm: 0, windKmh: 11, tempC: 30 })
  })
})

describe('weatherCrosses', () => {
  it('crosses at or over either line; never with no lines', () => {
    expect(weatherCrosses({ rainMm: 2, windKmh: 0 }, lines)).toBe(true)
    expect(weatherCrosses({ rainMm: 0, windKmh: 30 }, lines)).toBe(true)
    expect(weatherCrosses({ rainMm: 1.9, windKmh: 29 }, lines)).toBe(false)
    expect(weatherCrosses({ rainMm: 50, windKmh: 90 }, { rainMm: null, windKmh: null })).toBe(false)
    expect(weatherCrosses({ rainMm: null, windKmh: null }, lines)).toBe(false)
  })
})

describe('lineWeather (D181)', () => {
  const at = new Date('2027-03-10T06:10:00Z')
  it('a 2-hour cruise at 14:00 in the storm: over, and the closest dry departure with room is better', () => {
    const w = lineWeather({ hours, date: '2027-03-13', time: '14:00', minutes: 120, lines, departures: [{ time: '08:00', room: true }, { time: '10:00', room: true }, { time: '11:00', room: false }, { time: '14:00', room: true }, { time: '16:00', room: true }], checkedAt: at })
    expect(w).toEqual({
      checkedAt: '2027-03-10T06:10:00.000Z',
      rainMm: 4.2,
      windKmh: 36,
      tempC: 30,
      over: true,
      better: { time: '10:00', rainMm: 0, windKmh: 11 },
      options: [
        { time: '08:00', rainMm: 0, windKmh: 11, room: true, over: false },
        { time: '10:00', rainMm: 0, windKmh: 11, room: true, over: false },
        { time: '11:00', rainMm: 0, windKmh: 11, room: false, over: false },
        { time: '16:00', rainMm: 4.2, windKmh: 36, room: true, over: true }
      ]
    })
  })
  it('no better departure when every other one is wet or full', () => {
    const w = lineWeather({ hours, date: '2027-03-13', time: '14:00', minutes: 60, lines, departures: [{ time: '10:00', room: false }, { time: '16:00', room: true }], checkedAt: at })
    expect(w?.over).toBe(true)
    expect(w?.better).toBeNull()
  })
  it('dry at its own time: not over', () => {
    expect(lineWeather({ hours, date: '2027-03-13', time: '09:00', minutes: 60, lines, departures: [], checkedAt: at })?.over).toBe(false)
  })
  it('a departure the forecast doesn\'t reach counts as over; a stop it doesn\'t reach is not checked', () => {
    expect(lineWeather({ hours, date: '2027-03-13', time: '14:00', minutes: 60, lines, departures: [{ time: '22:00', room: true }], checkedAt: at })?.options[0]?.over).toBe(true)
    expect(lineWeather({ hours, date: '2027-03-20', time: '14:00', minutes: 60, lines, departures: [], checkedAt: at })).toBeNull()
  })
})

describe('weatherDue', () => {
  const now = new Date('2027-03-10T12:00:00Z')
  it('only within 7 days and not after the trip', () => {
    expect(weatherDue('2027-03-18', null, now)).toBe(false)
    expect(weatherDue('2027-03-17', null, now)).toBe(true)
    expect(weatherDue('2027-03-09', null, now)).toBe(false)
  })
  it('once a day before the day, every hour on it', () => {
    expect(weatherDue('2027-03-13', '2027-03-09T17:00:00Z', now)).toBe(false)
    expect(weatherDue('2027-03-13', '2027-03-09T15:59:00Z', now)).toBe(true)
    expect(weatherDue('2027-03-10', '2027-03-10T11:10:00Z', now)).toBe(false)
    expect(weatherDue('2027-03-10', '2027-03-10T11:05:00Z', now)).toBe(true)
  })
})

describe('the words', () => {
  it('says only what crossed', () => {
    expect(weatherWords({ rainMm: 4.2, windKmh: 36 }, lines)).toBe('rain of 4.2 mm in an hour and wind of 36 km/h')
    expect(weatherWords({ rainMm: 4.2, windKmh: 12 }, lines)).toBe('rain of 4.2 mm in an hour')
  })
  it('the guest\'s warning suggests the better time and promises nothing', () => {
    const m = weatherWarning({ label: 'Island cruise', day: 'Sat 13 Mar', time: '14:00', words: 'rain of 4.2 mm in an hour', better: '10:00', askable: true, link: 'https://x.test/booking/SNCH-1?t=a', brand: BRAND })
    expect(m.text).toContain('I\'d move it to 10:00: it looks dry then.')
    expect(m.text).toContain('only happens if the partner says yes')
    expect(m.sms).toBe('ShowUpGo: rain of 4.2 mm in an hour forecast for Island cruise, Sat 13 Mar 14:00. Move to 10:00? https://x.test/booking/SNCH-1?t=a')
  })
  it('on the day, or with nobody to answer a move, the warning offers none', () => {
    const m = weatherWarning({ label: 'Island cruise', day: 'Sat 13 Mar', time: '14:00', words: 'rain of 4.2 mm in an hour', better: '10:00', askable: false, link: 'L', brand: { name: 'S', short: 'S', tagline: '' } })
    expect(m.text).toContain('Ask us if you\'d like to change anything.')
    expect(m.text).not.toMatch(/move it to|partner says yes/)
    expect(m.sms).toBe('S: rain of 4.2 mm in an hour forecast for Island cruise, Sat 13 Mar 14:00. L')
  })
  it('a surprise\'s move notice says so first (D180)', () => {
    const n = moveNotice({ label: 'Island cruise', day: 'Sat 13 Mar', from: '14:00', to: '10:00', code: 'SNCH-1', link: 'L', brand: { name: 'S', short: 'S', tagline: '' }, surprise: true })
    expect(n.subject.startsWith('Surprise · Weather:')).toBe(true)
    expect(n.text.split('\n')[0]).toContain('SURPRISE')
    expect(n.sms).toContain('SURPRISE')
  })
  it('the partner\'s notice names no guest', () => {
    const n = moveNotice({ label: 'Island cruise', day: 'Sat 13 Mar', from: '14:00', to: '10:00', code: 'SNCH-1', link: 'https://x.test/admin/dodi/partner', brand: BRAND })
    expect(n.subject).toBe('Weather: move Island cruise on Sat 13 Mar from 14:00 to 10:00? (SNCH-1)')
    expect(n.sms.length).toBeLessThanOrEqual(160)
  })
})

describe('weatherClashes', () => {
  it('a departure overlapping another stop of the day clashes; one that ends before it starts doesn\'t', () => {
    const lunch = [{ time: '12:30', minutes: 90 }]
    expect(weatherClashes('10:00', 180, lunch)).toBe(true)
    expect(weatherClashes('10:00', 150, lunch)).toBe(false)
    expect(weatherClashes('14:00', 60, lunch)).toBe(false)
    expect(weatherClashes('13:30', 60, lunch)).toBe(true)
  })
})

describe('moves answered by staff, and the guest told (#536, D229)', () => {
  const base = { label: 'Island cruise', day: 'Sat 20 Mar', from: '14:00', to: '10:00', code: 'SNCH-ABC123', link: 'https://x/admin/senchi/bookings/SNCH-ABC123', brand: BRAND }
  it('staff are asked to call a partner with no login, or to answer for a stop they run', () => {
    const p = moveStaffNotice({ ...base, supplier: 'Dodi World' })
    expect(p.subject).toBe('Weather: move Island cruise on Sat 20 Mar from 14:00 to 10:00? (SNCH-ABC123)')
    expect(p.text).toContain('Dodi World can\'t answer here yet: call them')
    expect(p.text).toContain('Nothing moves until you record a yes.')
    expect(moveStaffNotice({ ...base, supplier: null }).text).toContain('You run this stop')
  })
  it('a surprise says so first, in the subject and the text', () => {
    const p = moveStaffNotice({ ...base, supplier: 'Dodi World', surprise: true })
    expect(p.subject.startsWith('Surprise · ')).toBe(true)
    expect(p.text.split('\n')[0]).toMatch(/SURPRISE/)
  })
  it('the guest hears yes with the new time, or no with the time kept', () => {
    const yes = moveAnswerMessage({ ...base, answer: 'yes', from: '10:00', link: 'https://x/booking/SNCH-ABC123?token=t' })
    expect(yes.subject).toBe('Island cruise moved to 10:00, Sat 20 Mar')
    expect(yes.text).toContain('now starts at 10:00')
    expect(yes.text).toContain('the price is the same')
    expect(yes.sms).toBe('ShowUpGo: Island cruise Sat 20 Mar moved to 10:00. https://x/booking/SNCH-ABC123?token=t')
    const no = moveAnswerMessage({ ...base, answer: 'no', link: 'https://x/booking/SNCH-ABC123?token=t' })
    expect(no.subject).toBe('Island cruise stays at 14:00, Sat 20 Mar')
    expect(no.text).toContain('can\'t move to 10:00, so it stays at 14:00')
    expect(no.text).not.toContain('price')
    // Neutral: a stop the host runs is answered by staff, not a partner
    expect(no.sms).toBe('ShowUpGo: Island cruise Sat 20 Mar stays at 14:00; it can\'t be moved. https://x/booking/SNCH-ABC123?token=t')
  })
})
