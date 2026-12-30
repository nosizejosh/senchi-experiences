import { describe, expect, it } from 'vitest'
import { paidForStop } from '../../../layers/tripdays/shared/utils/paidForStop'
import { logWords, minutesBetween, responseWords, type LogLine } from '../../../layers/tripdays/shared/utils/incidentView'
import { emergencyProblem, fillMessage, FIRST_EMERGENCY, FIRST_RUNBOOKS, hospitalsNear, INCIDENT_KINDS, MESSAGE_MAX, runbookProblem, rungWords } from '../../../layers/tripdays/shared/utils/runbooks'
import { newsMessage } from '../../../layers/tripdays/shared/utils/tripDayWords'

/** What to do when a trip goes wrong (#1113, D476, D477) */
describe('the runbooks as they begin', () => {
  it('each kind has one that could be saved, and each but medical a message', () => {
    for (const k of INCIDENT_KINDS) expect(runbookProblem(FIRST_RUNBOOKS[k]), k).toBeNull()
    expect(INCIDENT_KINDS.filter(k => !FIRST_RUNBOOKS[k].message)).toEqual(['medical'])
  })
  it('medical is first, begins with ringing for help, and comes to money last', () => {
    expect(INCIDENT_KINDS[0]).toBe('medical')
    const opens = FIRST_RUNBOOKS.medical.steps.map(s => s.opens)
    expect(FIRST_RUNBOOKS.medical.steps[0]!.text).toMatch(/^Ring for help first/)
    expect(opens.indexOf('remedy')).toBe(opens.length - 1)
  })
  it('112 is the first number, the hospital is the one Josh named, and nobody is said to have rung any', () => {
    expect(emergencyProblem(FIRST_EMERGENCY)).toBeNull()
    expect(FIRST_EMERGENCY.numbers.map(n => n.number)).toEqual(['112', '193', '191', '192'])
    expect(FIRST_EMERGENCY.hospitals.map(h => h.name)).toEqual(['VRA Hospital, Akosombo'])
    expect([...FIRST_EMERGENCY.numbers, ...FIRST_EMERGENCY.hospitals].every(x => x.rungOn === null)).toBe(true)
  })
})

describe('an edit', () => {
  const steps = [{ id: 'a', text: 'Ring them', opens: null }]
  it('says what is wrong with a runbook', () => {
    expect(runbookProblem({ steps: [], message: '' })).toMatch(/1 to 15/)
    expect(runbookProblem({ steps: [{ id: 'a', text: ' ', opens: null }], message: '' })).toMatch(/its words/)
    expect(runbookProblem({ steps: [...steps, ...steps], message: '' })).toMatch(/same id/)
    expect(runbookProblem({ steps, message: 'Hello {phone}' })).toMatch(/\{phone\}/)
    expect(runbookProblem({ steps, message: 'x'.repeat(MESSAGE_MAX + 1) })).toMatch(/400/)
  })
  it('and with the numbers: never none, never one that can\'t be dialled, a place in full or not at all', () => {
    const [n, h] = [FIRST_EMERGENCY.numbers[0]!, FIRST_EMERGENCY.hospitals[0]!]
    expect(emergencyProblem({ numbers: [], hospitals: [h] })).toMatch(/at least one/)
    expect(emergencyProblem({ numbers: [{ ...n, number: '11 2' }], hospitals: [] })).toMatch(/digits alone/)
    expect(emergencyProblem({ numbers: [n], hospitals: [{ ...h, lng: null }] })).toMatch(/both parts/)
    expect(emergencyProblem({ numbers: [n], hospitals: [{ ...h, number: null }] })).toBeNull()
  })
})

describe('what is shown', () => {
  it('the nearest hospital first, one with no place last, and no distance when the stop has none', () => {
    const at = (name: string, lat: number | null) => ({ name, address: '', lat, lng: lat == null ? null : 0, number: null, rungOn: null })
    const list = [at('Unpinned', null), at('Far', 5.6), at('Near', 6.2)]
    const metres = (a: { lat: number }, b: { lat: number }) => Math.round(Math.abs(a.lat - b.lat) * 111_000)
    expect(hospitalsNear({ lat: 6.25, lng: 0 }, list, metres).map(n => [n.hospital.name, n.metres])).toEqual([['Near', 5550], ['Far', 72150], ['Unpinned', null]])
    expect(hospitalsNear(null, list, metres).every(n => n.metres === null)).toBe(true)
  })
  it('a number says when it was rung, and that it is old once it is', () => {
    expect(rungWords(null, '2027-02-13', 90)).toEqual({ words: 'Not rung yet', old: true })
    expect(rungWords('2027-02-13', '2027-02-13', 90)).toEqual({ words: 'Rung today', old: false })
    expect([rungWords('2026-11-15', '2027-02-13', 90), rungWords('2026-11-14', '2027-02-13', 90)].map(r => r.old)).toEqual([false, true])
  })
  it('the first answer is counted in started minutes', () => {
    expect([minutesBetween('2027-02-13T10:00:00Z', '2027-02-13T10:15:00Z'), minutesBetween('2027-02-13T10:00:00Z', '2027-02-13T10:15:01Z')]).toEqual([15, 16])
    const i = { toldAt: '2027-02-13T10:00:00Z', answeredAt: null, answeredBy: null, closedAt: null }
    expect(responseWords(i, 15, new Date('2027-02-13T10:16:00Z'))).toEqual({ words: 'Nobody has answered for 16 minutes', late: true })
    expect(responseWords({ ...i, answeredAt: '2027-02-13T10:01:00Z', answeredBy: 'Esi' }, 15, new Date())).toEqual({ words: 'Esi has it, after 1 minute', late: false })
  })
  it('the log says how a message went and what came of a request', () => {
    const l: LogLine = { id: 'x', what: 'message', step: null, words: null, by: 'Esi', at: '2027-02-13T10:05:00.000Z', amountPesewas: null, approvals: [], went: ['whatsapp', 'email'] }
    const cedis = (n: number) => `GH₵${n / 100}`
    expect(logWords(l, cedis)).toBe('10:05 · Wrote to the guest by WhatsApp and email · Esi')
    expect(logWords({ ...l, went: [] }, cedis)).toContain('nothing went')
    expect(logWords({ ...l, what: 'refund_asked', went: null, amountPesewas: 20_000, approvals: ['declined'] }, cedis)).toContain('Asked for GH₵200 back: declined')
  })
})

describe('what is written', () => {
  it('fills in the stop and the time, or leaves the time out, on one line', () => {
    expect(fillMessage('{stop} at {time} isn\'t there.\nSorry, {name}', { name: 'Ama', stop: 'lake cruise', time: '10:00' })).toBe('Lake cruise at 10:00 isn\'t there. Sorry, Ama')
    expect(fillMessage(FIRST_RUNBOOKS.partner_no_show.message, { name: 'Ama', stop: 'Lake cruise', time: '' })).toMatch(/^Lake cruise isn't there yet/)
  })
  it('ends a sentence once, inside the template\'s own', () => {
    const base = { code: 'SNCH-7KQ2MD', link: 'https://site.test/booking/SNCH-7KQ2MD?token=a.b', brand: { name: 'Site Name', short: 'Site', tagline: 'Fun' } }
    expect(newsMessage({ ...base, words: 'Another car is coming' }).template.body.at(-1)).toBe('Another car is coming.')
    expect(newsMessage({ ...base, words: 'Another car is coming!' }).sms).toContain('coming! SNCH-7KQ2MD')
  })
})

describe('what a guest paid for one stop', () => {
  const b = { totalPesewas: 90_000, discountPesewas: 10_000, onDate: '2027-02-13' }
  it('is its price less its part of an offer code, as the terms count it; an order in the flat had none off', () => {
    expect(paidForStop({ amountPesewas: 40_000 }, { ...b, discountPesewas: 0 }, '2027-02-13')).toBe(40_000)
    expect(paidForStop({ amountPesewas: 40_000 }, b, '2027-02-13')).toBe(36_000)
    expect(paidForStop({ amountPesewas: 40_000, inStay: true }, b, '2027-02-13')).toBe(40_000)
  })
  it('is the same the day after, and nothing for a stop with no price', () => {
    expect(paidForStop({ amountPesewas: 40_000 }, b, '2027-02-14')).toBe(36_000)
    expect(paidForStop({ amountPesewas: null }, b, '2027-02-13')).toBe(0)
  })
})
