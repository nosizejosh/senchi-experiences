import { describe, expect, it } from 'vitest'
import { dutyNext, dutyOrder, dutyTap, readDutyTap, type OnRoster } from '../../../layers/tripdays/shared/utils/dutyOrder'
import { boardOrder, callWords, tripNeeds, weatherLine, type BoardStop, type BoardTrip } from '../../../layers/tripdays/shared/utils/tripBoard'
import { TRIP_DAY_RULES } from '../../../layers/tripdays/shared/utils/tripDayRules'
import { chaseMessage, driverAskMessage, driverMessage, dutyMessage, staffRingMessage } from '../../../layers/tripdays/shared/utils/tripDayWords'
import { readTap } from '../../../layers/messaging/shared/utils/partnerMessages'
import { checkRules } from '../../../layers/shared/shared/utils/ruleSettings'
import { siteBrand } from '../../../layers/themes/shared/utils/siteBrand'
import { gsmText } from '../../../server/utils/sms'

/** Trip days (#1112, D474, D475): who is called, what is written, what the board puts first */
const [A, B, C] = ['a', 'b', 'c'].map(x => `01a22222-2222-7222-8222-22222222222${x}`) as [string, string, string]
const all = [0, 1, 2, 3, 4, 5, 6]
const SAT = '2027-02-13'

describe('who is on duty', () => {
  const people: OnRoster[] = [{ id: B, position: 2, weekdays: all }, { id: A, position: 1, weekdays: all }, { id: C, position: 3, weekdays: [1, 2, 3, 4, 5] }]
  it('goes by the order on the roster, and by whose weekday it is', () => {
    expect(dutyOrder(people, SAT)).toEqual([A, B])
    expect(dutyOrder(people, '2027-02-15')).toEqual([A, B, C])
  })
  it('a day can have its own order; someone who has left the roster is skipped, and a day left with nobody is as usual', () => {
    expect(dutyOrder(people, SAT, [C, A])).toEqual([C, A])
    expect(dutyOrder(people, SAT, ['01a22222-2222-7222-8222-222222222299', B, B])).toEqual([B])
    expect(dutyOrder(people, SAT, ['01a22222-2222-7222-8222-222222222299'])).toEqual([A, B])
  })
  it('each is called in turn, everybody as often as the settings say, then nobody', () => {
    expect([0, 1, 2, 3, 4, 5].map(step => dutyNext([A, B], 2, step))).toEqual([A, B, A, B, null, null])
    // One person alone is called again and again
    expect([0, 1, 2, 3].map(step => dutyNext([A], 3, step))).toEqual([A, A, A, null])
    expect(dutyNext([], 3, 0)).toBeNull()
  })
  it('a tap names its call, and nothing else reads as one', () => {
    expect(readDutyTap(dutyTap(A))).toBe(A)
    for (const x of [null, '', 'duty:take:', `duty:drop:${A}`, `ask:yes:${A}`, `${dutyTap(A)} `, `x${dutyTap(A)}`]) expect(readDutyTap(x), String(x)).toBeNull()
  })
})

describe('what is written', () => {
  const brand = { name: 'Site Name', short: 'Site', tagline: 'Fun' }
  const stop = { lineId: A, code: 'SNCH-7KQ2MD', label: 'Lake cruise', onDate: SAT, startTime: '10:00', units: 4, unitLabel: '4 people', surprise: false, brand, slug: 'dodi-world', base: 'https://site.test' }
  const now = new Date('2027-02-12T18:00:00Z')
  const chase = chaseMessage({ ...stop, dueAt: '2027-02-12T20:00:00Z' }, now)
  it('a partner is asked with the same Yes and No as the first time', () => {
    expect(chase.template).toMatchObject({ name: 'partner_chase', link: 'dodi-world/partner' })
    expect(chase.template.replies!.map(r => readTap(r)?.kind)).toEqual(['yes', 'no'])
    expect(chase.template.body).toEqual([siteBrand().name, 'Lake cruise', 'Sat 13 Feb, 10:00', '4 people', '20:00 today', 'SNCH-7KQ2MD'])
    expect(chase.text).toContain('no answer by then counts as no')
  })
  it('a surprise says so on every channel, and leaves one full stop', () => {
    const m = chaseMessage({ ...stop, surprise: true, dueAt: '2027-02-12T20:00:00Z' }, now)
    for (const w of [m.sms, m.text, m.template.body[3]!]) expect(w).toMatch(/surprise/i)
    expect(m.template.body[3]).not.toMatch(/\.$/)
  })
  it('a pick-up asks for the three things, and opens on the partner\'s Drivers page', () => {
    const m = driverAskMessage({ ...stop, label: 'Pick-up from Accra', by: '08:00' })
    expect(m.template).toMatchObject({ name: 'driver_ask', link: 'dodi-world/partner/drivers' })
    for (const w of [m.sms, m.text]) expect(w).toMatch(/name, phone( number)? and car by 08:00/)
  })
  it('the guest gets the name, number, car and pick-up, on the phone and by email', () => {
    const m = driverMessage({ code: 'SNCH-7KQ2MD', link: 'https://site.test/booking/SNCH-7KQ2MD?token=abc', onDate: SAT, pickup: 'at 09:00, Kotoka Terminal 3', driver: { name: 'Kofi', phone: '+233200000000', car: 'White Hiace, GR 1234-24' }, brand })
    expect(m.template).toMatchObject({ name: 'driver_details', link: 'SNCH-7KQ2MD?token=abc', body: [siteBrand().name, 'Sat 13 Feb', 'Kofi', '+233200000000', 'White Hiace, GR 1234-24', 'at 09:00, Kotoka Terminal 3', 'SNCH-7KQ2MD'] })
    for (const w of [m.sms, m.text]) for (const x of ['Kofi', '+233200000000', 'White Hiace, GR 1234-24', 'at 09:00']) expect(w).toContain(x)
    // It goes on a funeral's morning too: no line for fun
    expect(m.text).not.toContain('Fun')
  })
  it('a call says what and how long, with a button and a way to the board', () => {
    const m = dutyMessage({ id: A, title: 'Lake cruise has no yes yet', what: 'SNCH-7KQ2MD, Sat 13 Feb.', minutes: 10, base: 'https://site.test', brand })
    expect(m.template).toMatchObject({ name: 'duty_page', link: `82brands/trip-days?call=${A}`, replies: [dutyTap(A)] })
    expect(m.sms).toContain(`/admin/82brands/trip-days?call=${A}`)
    expect(m.sms).toContain('10 minutes')
  })
  it('a partner with no login is rung by the host\'s people, who record it on the booking', () => {
    const t = staffRingMessage({ ...stop, hostSlug: 'senchi', partner: 'Dodi World', what: 'answer', by: '20:00 today' })
    expect(t.subject).toContain('Ring Dodi World')
    expect(t.text).toContain('https://site.test/admin/senchi/bookings/SNCH-7KQ2MD')
  })
  it('every text goes in plain characters', () => {
    const texts = [chase.sms, driverAskMessage({ ...stop, by: '08:00' }).sms, dutyMessage({ id: A, title: 'x', what: 'y', minutes: 5, base: 'https://site.test', brand }).sms]
    for (const t of texts) expect(gsmText(t)).toBe(t)
  })
})

describe('what the board puts first', () => {
  const stop = (o: Partial<BoardStop> = {}): BoardStop => ({ lineId: A, label: 'Lake cruise', date: SAT, time: '10:00', place: null, runBy: 'Dodi World', own: false, phone: null, answer: 'yes', dueAt: null, transfer: false, driver: null, weather: null, tapped: null, call: null, askedAt: null, ...o })
  const trip = (code: string, stops: BoardStop[], o: Partial<BoardTrip> = {}): BoardTrip => ({ code, host: 'Senchi', hostSlug: 'senchi', occasion: 'Lake day-out', guests: 4, date: SAT, days: 1, lead: 'Ama', surprise: false, calm: false, leftPesewas: 0, onCredit: false, stops, ...o })
  const driver = { name: 'Kofi', phone: '+233200000000', car: 'Hiace', version: 2, withGuest: false, byHand: false }
  it('says what each trip still needs', () => {
    expect(tripNeeds(trip('A', [stop()]))).toEqual([])
    expect(tripNeeds(trip('A', [stop({ answer: 'waiting' })]))).toEqual(['answer'])
    // A driver we know and the guest doesn't is still missing to the guest
    expect(tripNeeds(trip('A', [stop({ transfer: true, driver })]))).toEqual(['driver'])
    expect(tripNeeds(trip('A', [stop({ transfer: true, driver: { ...driver, withGuest: true } })]))).toEqual([])
    // Already on the way: nobody needs a name any more
    expect(tripNeeds(trip('A', [stop({ transfer: true, tapped: 'Picked up 09:02' })]))).toEqual([])
    expect(tripNeeds(trip('A', [stop({ call: { id: B, title: 'x', status: 'nobody', by: null, calls: 6, since: '' } })]))).toEqual(['call'])
    expect(tripNeeds(trip('A', [stop({ call: { id: B, title: 'x', status: 'taken', by: 'Esi', calls: 1, since: '' } })]))).toEqual([])
  })
  it('money left shows, but a company\'s credit isn\'t money unpaid', () => {
    expect(tripNeeds(trip('A', [stop()], { leftPesewas: 5000 }))).toEqual(['money'])
    expect(tripNeeds(trip('A', [stop()], { leftPesewas: 5000, onCredit: true }))).toEqual([])
  })
  it('a trip that needs something is first, whatever its time; the rest by when they start', () => {
    const [early, late, needs] = [trip('EARLY', [stop({ time: '07:00' })]), trip('LATE', [stop({ time: '15:00' })], { leftPesewas: 100 }), trip('NEEDS', [stop({ time: '16:00', answer: 'waiting' })])]
    expect(boardOrder([late, early, needs]).map(t => t.code)).toEqual(['NEEDS', 'EARLY', 'LATE'])
  })
  it('a forecast says only what it has', () => {
    const w = { checkedAt: '', over: false }
    expect(weatherLine({ ...w, rainMm: 2.4, windKmh: 18.2, tempC: 30.6 })).toBe('2.4 mm rain, wind 18 km/h, 31°')
    expect(weatherLine({ ...w, rainMm: 0, windKmh: null, tempC: null })).toBe('dry')
    expect(weatherLine({ ...w, rainMm: null, windKmh: null, tempC: null })).toBe('No forecast yet')
  })
  it('a call says who has it', () => {
    const c = { id: A, title: 'x', since: '' }
    expect([callWords({ ...c, status: 'taken', by: 'You', calls: 1 }), callWords({ ...c, status: 'taken', by: 'Esi', calls: 1 }), callWords({ ...c, status: 'calling', by: null, calls: 1 })]).toEqual(['You have it', 'Esi has it', 'Calling, 1 call so far'])
  })
})

describe('its settings', () => {
  it('call the next person after ten minutes by default, and refuse none at all', () => {
    expect(TRIP_DAY_RULES.defaults).toMatchObject({ callMinutes: 10, callRounds: 3, chaseMinutes: 60, chaseTimes: 3 })
    expect(checkRules(TRIP_DAY_RULES, { ...TRIP_DAY_RULES.defaults, callMinutes: 1 })).toHaveProperty('error')
  })
})
