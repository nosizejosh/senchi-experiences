import { describe, expect, it } from 'vitest'
import { template } from '../../../layers/messaging/shared/utils/templates'
import { readdirSync, readFileSync } from 'node:fs'
import { decideAt, needWords, promiseWords, startsAt, ticketBlockers, ticketNews, ticketVerdict, type TicketAsk, type TicketNews, type TicketProduct } from '../../../layers/trails/shared/utils/huntTicket'
import { HUNT_TICKET_RULES } from '../../../layers/trails/shared/utils/huntTicketRules'
import { HUNT_RULES } from '../../../layers/trails/shared/utils/huntRules'
import type { Treasure } from '../../../layers/trails/shared/utils/trail'

const rules = { ...HUNT_TICKET_RULES.defaults, open: 'on' as const }
const treasure = (id: string, more: Partial<Treasure> = {}): Treasure => ({ id, kind: 'story', name: `The ${id}`, hint: 'Look up', story: 'A story long enough to be one.', lat: 6.21, lng: 0.08, byWater: false, opens: null, closes: null, photo: null, audio: null, ...more })
const trail = { mode: 'walk' as const, title: 'The town', intro: 'A walk round the old town.', treasures: [treasure('aaaaaa'), treasure('bbbbbb'), treasure('cccccc'), treasure('dddddd', { byWater: true })] }
const ask = (more: Partial<TicketAsk> = {}): TicketAsk => ({ product: 'x', date: '2027-03-13', from: '10:00', to: '12:00', least: 8, most: 24, ifShort: 'refund', moveTo: '', agreed: false, prize: '', ...more })
const product = (more: Partial<TicketProduct> = {}): TicketProduct => ({ priced: true, anyDay: false, closed: [], kind: 'experience', priceBasis: 'per_person', bookingMode: 'instant', inStay: 'no', allotment: 0, trail, runs: false, standing: false, ...more })
const NOW = new Date('2027-02-01T00:00:00Z')
const stops = (a: Partial<TicketAsk> = {}, p: Partial<TicketProduct> | null = {}, r = rules, now = NOW, soonest = 0) => ticketBlockers(ask(a), p && product(p), r, HUNT_RULES.defaults, now, { latest: '2028-08-01', earliest: at => new Date(at.getTime() + soonest * 86_400_000).toISOString().slice(0, 10) })
const move = { ifShort: 'move' as const, moveTo: '2027-03-20', agreed: true }

describe('putting a public hunt on sale (#1114)', () => {
  it('one with a price, a trail and a day in daylight can go on sale, to be refunded or to move', () => {
    expect(stops()).toEqual([])
    expect(stops(move)).toEqual([])
  })
  it('nothing goes on sale while the switch is off, which it is by default', () => {
    expect(HUNT_TICKET_RULES.defaults.open).toBe('off')
    expect(stops({}, {}, HUNT_TICKET_RULES.defaults)).toEqual(['Selling hunts by the ticket is off: System → Planner, Hunts by the ticket'])
  })
  it.each<[string, Partial<TicketAsk>, Partial<TicketProduct> | null, string]>([
    ['no product', {}, null, 'Choose the product it is sold as'],
    ['no price', {}, { priced: false }, 'Give its product a price first: Catalogue, the product, Price'],
    ['on sale for any day already', {}, { anyDay: true }, 'Its product is on sale with no start times, so people can ask for any day. Take it off sale, do this, then put it back'],
    ['a day that is closed', {}, { closed: ['2027-03-13'] }, 'The day is closed for this product: Catalogue, the product, Closed dates'],
    ['a second day that is closed', move, { closed: ['2027-03-20'] }, 'The second day is closed for this product: Catalogue, the product, Closed dates'],
    ['a price for a group', {}, { priceBasis: 'group' }, 'Its product must be an experience priced per person, and not on the in-stay menu'],
    ['on the in-stay menu', {}, { inStay: 'also' }, 'Its product must be an experience priced per person, and not on the in-stay menu'],
    ['on request', {}, { bookingMode: 'on_request' }, 'Its product must book at once: a ticket can\'t wait for a partner\'s yes'],
    ['a partner asked past ten', {}, { allotment: 10 }, 'Its partner is asked after 10 places a day: set that to 0, or to 24 or more'],
    ['days of its own', {}, { runs: true }, 'This product runs on other days too. A hunt by the ticket needs a product of its own, with no start times'],
    ['a hunt already', {}, { standing: true, runs: true }, 'This product has a hunt on sale or still to come'],
    ['no trail', {}, { trail: null }, 'Write its trail first: Catalogue, the product, Treasure trail'],
    ['a boat trip', {}, { trail: { ...trail, mode: 'boat' } }, 'A hunt is on foot: this trail is a boat trip'],
    ['one player', { least: 1 }, {}, 'The least number is 2 or more'],
    ['least over most', { least: 12, most: 10 }, {}, 'The least number can\'t be more than the most'],
    ['more than the teams hold', { most: 25 }, {}, '6 teams of 4 hold 24 players at most'],
    ['into dusk', { from: '16:00', to: '17:30' }, {}, 'End by 17:12: the sun sets about 18:12'],
    ['the cutoff has passed', { date: '2027-02-03' }, {}, 'It is decided 72 hours before the start, and that has passed: choose a later day'],
    ['a second day before the first', { ...move, moveTo: '2027-03-06' }, {}, 'The second day must come after the first'],
    ['the same day twice', { ...move, moveTo: '2027-03-13' }, {}, 'The second day must come after the first'],
    ['the partner not asked about the second day', { ...move, agreed: false }, {}, 'Confirm that whoever runs it has agreed to both days'],
    ['no second day', { ...move, moveTo: '' }, {}, 'The second day: give the day, the start and the end']
  ])('says what stops it: %s', (_n, a, p, words) => expect(stops(a, p)).toContain(words))
  it('whoever is moved has a day at least before it is counted again', () => {
    // 10:00 on the 14th is counted at 10:00 on the 11th, a day after the 13th's count on the 10th
    expect(stops({ ...move, moveTo: '2027-03-14' })).toEqual([])
    expect(stops({ ...move, moveTo: '2028-09-01' })).toEqual(['The second day is further ahead than people can book'])
    // Moving a booking is refused inside the first day people can book from: nobody would be moved
    expect(stops({ ...move, moveTo: '2027-03-16' }, {}, rules, NOW, 7)).toEqual(['The second day is sooner than people can book by then (System → Bookings, the first day people can book from): choose a later one'])
    expect(stops({ ...move, moveTo: '2027-03-17' }, {}, rules, NOW, 7)).toEqual([])
  })
})

describe('the cutoff', () => {
  const at = (s: string) => new Date(`2027-03-${s}:00Z`)
  const t = { least: 8, decideAt: decideAt('2027-03-13', '10:00', 72), startsAt: startsAt('2027-03-13', '10:00'), sold: 5, held: 0, graceMinutes: 30 }
  it('is its hours before the start', () => expect(t.decideAt).toEqual(at('10T10:00')))
  it.each<[string, Partial<typeof t>, string, string]>([
    ['before it, however many have paid', { sold: 24 }, '10T09:59', 'wait'],
    ['with exactly the least number', { sold: 8 }, '10T10:00', 'going'],
    ['one short', { sold: 7 }, '10T10:00', 'short'],
    ['nobody at all', { sold: 0 }, '10T10:00', 'short'],
    ['one short and somebody paying for it', { sold: 7, held: 1 }, '10T10:00', 'wait'],
    ['still paying when the wait is over', { sold: 7, held: 1 }, '10T10:30', 'short'],
    ['two short and one paying: it can\'t get there', { sold: 6, held: 1 }, '10T10:00', 'short'],
    ['no waiting when that is set to 0', { sold: 7, held: 1, graceMinutes: 0 }, '10T10:00', 'short'],
    ['nobody decided before the start: a person does', { sold: 7 }, '13T10:00', 'late'],
    ['enough, decided late', { sold: 8 }, '13T10:00', 'going']
  ])('%s', (_n, more, now, v) => expect(ticketVerdict({ ...t, ...more }, at(now))).toBe(v))
})

describe('what a ticket holder reads', () => {
  const brand = { name: 'Show Up And Go', short: 'ShowUpGo', campaign: null, tagline: null, taglineQuiet: null } as unknown as TicketNews['brand']
  const news = (more: Partial<TicketNews> = {}) => ticketNews({ what: 'refunded', title: 'Hill Town Hunt', code: 'SNCH-7KQ2MD', link: 'https://x.test/b', date: '2027-03-13', from: '10:00', brand, ...more })
  it('the promise says the number, the moment and what happens', () => {
    const when = { least: 8, decideAt: new Date('2027-03-10T10:00:00Z') }
    expect(promiseWords({ ...when, ifShort: 'refund', moveTo: null })).toBe('It goes ahead with 8 players or more. If fewer have paid by Wed 10 Mar at 10:00, it is off and all your money goes back.')
    expect(promiseWords({ ...when, ifShort: 'move', moveTo: '2027-03-20' })).toContain('it moves to Sat 20 Mar, same time, and your ticket moves with it')
  })
  it('on: the day, and the way into the lobby for everyone they got a ticket for (#1336)', () => {
    const n = news({ what: 'on' })
    expect(n.subject).toContain(' is on (')
    expect(n.sms).toContain('each plays on their own phone')
    expect(n.text).not.toMatch(/money|refund/i)
  })
  it('the same news in one line, for WhatsApp\'s template, however it was typed (#1338)', () => {
    const until = new Date('2027-03-17T10:00:00Z')
    for (const n of [news({ what: 'on' }), news({ what: 'moved', moveTo: '2027-03-20', until }), news({ calledOff: 'Heavy rain\nall day' }), news({ what: 'unpaid' })]) {
      expect(n.line).not.toMatch(/[\n\t]| {2}|https?:/)
      const t = template('hunt_news', ['SNCH-7KQ2MD', n.line], { link: 'SNCH-7KQ2MD?token=x' })
      expect(t.body).toHaveLength(3)
      // `templateValue()` cuts a value at 400
      expect(n.line.length).toBeLessThanOrEqual(400)
    }
    expect(news({ what: 'moved', moveTo: '2027-03-20', until }).line).toBe('Hill Town Hunt moves from Sat 13 Mar to Sat 20 Mar, same time, 10:00. Too few people had tickets by the cutoff. Your ticket has moved with it. If that day doesn\'t suit you, ask from your booking\'s page before Wed 17 Mar at 10:00 and all your money goes back.')
  })
  it('the headline until the least is reached', () => {
    expect([0, 5, 7, 8, 11].map(s => needWords(s, 8))).toEqual(['Eight more and it\'s on', 'Three more and it\'s on', 'One more and it\'s on', 'It\'s on', 'It\'s on'])
  })
  it('refunded: all of it, and nothing to do', () => {
    expect(news().sms).toContain('Hill Town Hunt on Sat 13 Mar is off. Too few people had tickets by the cutoff. All your money goes back')
    expect(news({ calledOff: 'Heavy rain all day' }).text).toContain('is off. Heavy rain all day.')
  })
  it('moved: the day, and until when they can say no', () => {
    const m = news({ what: 'moved', moveTo: '2027-03-20', until: new Date('2027-03-17T10:00:00Z') })
    expect(m.subject).toBe('Hill Town Hunt moves to Sat 20 Mar (SNCH-7KQ2MD)')
    expect(m.sms).toContain('before Wed 17 Mar at 10:00 and all your money goes back')
  })
  it('not paid yet: nobody is told that money is on its way', () => {
    expect(news({ what: 'unpaid' }).text).toContain('nothing was taken')
    expect(news({ what: 'unpaid' }).text).not.toContain('All your money')
  })
})

describe('the money is the booking layer\'s (D35, D88)', () => {
  const code = ['huntTicketData', 'huntTicketSettle', 'huntTicketAsk'].map(f => readFileSync(`layers/trails/server/utils/${f}.ts`, 'utf8')).join('\n')
  it('no price is taken from the form, and no refund or payment is made or written here', () => {
    expect(readFileSync('layers/trails/server/utils/huntTicketAsk.ts', 'utf8')).not.toMatch(/pesewas|price:/i)
    expect(code).not.toMatch(/\b(prepareRefund|sendRefund|createRefund|refundPayment|paymentRefund)\b|(insert|update|delete)\((payment|booking|bookingLine|hold)\)/)
  })
  it('everyone gets all of it back, never what the terms would leave', () => {
    expect([...code.matchAll(/await cancelBooking\([^\n]*/g)].map(m => m[0])).toEqual([expect.stringContaining('why: \'full_refund\'')])
  })
  it('a booking with other stops is a person\'s', () => {
    const one = code.slice(code.indexOf('async function settleOne'), code.indexOf('/** Tells one ticket holder'))
    expect(one.indexOf('lines.length > ours.length')).toBeGreaterThan(0)
    expect(one.indexOf('lines.length > ours.length')).toBeLessThan(one.indexOf('moveBooking('))
  })
})

describe('the rest of the app keeps a hunt\'s promise (D517)', () => {
  // A new product has no hunt yet
  const fresh = ['layers/catalogue/server/utils/partnerListings.ts']
  it('whatever writes a product\'s days asks the hunt guard first', () => {
    const files = ['layers', 'server'].flatMap(d => readdirSync(d, { recursive: true, encoding: 'utf8' }).map(f => `${d}/${f.replace(/\\/g, '/')}`)).filter(f => f.endsWith('.ts') && !f.includes('node_modules'))
    const writers = files.filter(f => /\.(insert|update|delete)\((scheduleRule|scheduleException)\)/.test(readFileSync(f, 'utf8')))
    expect(writers.length).toBeGreaterThan(5)
    expect(writers.filter(f => !fresh.includes(f) && !f.includes('/trails/server/utils/huntTicket') && !/await keepHunt(Times|Day)\(/.test(readFileSync(f, 'utf8')))).toEqual([])
  })
  it('a save in Catalogue and a cancellation ask it too', () => {
    expect(readFileSync('layers/catalogue/server/api/host/[slug]/products/[id].patch.ts', 'utf8')).toContain('await huntProductProblem(')
    expect(readFileSync('layers/booking/server/utils/cancelBooking.ts', 'utf8').match(/await promisedInFull\(/g)).toHaveLength(2)
  })
})
