import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { agreementHashInput, agreementLines, agreementParts, agreementSchedule, foldLines, rateNotSigned, sameSchedule, signerName, signingOpen, tickedAll } from '../../../layers/field/shared/utils/agreement'
import { AGREEMENT_RULES } from '../../../layers/field/shared/utils/agreementRules'
import { AGREEMENT_NOW, AGREEMENT_TEXTS, agreementBody, termsApart } from '../../../layers/field/shared/utils/agreementText'
import { emptyPack, type PackFields } from '../../../layers/field/shared/utils/packs'
import { PDF_LINE } from '../../../layers/booking/shared/utils/payouts'

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const names = { seller: 'Seller Ltd', site: 'The Site', party: 'Kofi\'s Boats' }
const pack: PackFields = { ...emptyPack(), kind: 'experience', bookingMode: 'on_request', outing: 'water', rates: [{ label: 'Adult', pesewas: 15_000, basis: 'per_person' }, { label: 'Whole boat', pesewas: 90_000, basis: 'group' }], included: ['Life jacket', 'Water'], days: [6, 0], places: 12, noticeHours: 24, meeting: { lat: 6.2, lng: 0.1 }, meetingNote: 'The blue gate' }

describe('the standard agreement, by version (#1105, D505)', () => {
  it('never changes once it is there: new words are a new version, with its own fingerprint here', () => {
    expect(Object.fromEntries(Object.entries(AGREEMENT_TEXTS).map(([v, { draft: _d, ...t }]) => [v, sha(JSON.stringify(t))]))).toEqual({ 1: '67575126fc858dbe328ff58fdfa808f29c6b31dc376477742581745c5271c36a' })
    expect(AGREEMENT_TEXTS[AGREEMENT_NOW]).toBeDefined()
  })
  it('is whole, with the names in it and nothing left to fill', () => {
    for (const v of Object.keys(AGREEMENT_TEXTS)) {
      const body = agreementBody(v, names)
      expect(body).not.toMatch(/[{}]/)
      expect(body).toContain('This is between Seller Ltd ("we"), which runs The Site, and Kofi\'s Boats ("you").')
      const { title, parts } = agreementParts(body)
      expect(title).toBe(AGREEMENT_TEXTS[v]!.title)
      expect(parts.filter(p => p.heading)).toHaveLength(AGREEMENT_TEXTS[v]!.clauses.length)
      expect(parts.at(-1)!.lines[0]).toMatch(/^I have read this agreement and its schedule\./)
    }
  })
  it('puts a name in as it is, whatever it looks like', () => {
    expect(agreementBody('1', { ...names, party: '{seller} $& Ltd' })).toContain('and {seller} $& Ltd ("you")')
  })
})

describe('the schedule, from the pack', () => {
  const s = agreementSchedule(pack, true)
  it('is a line for each thing, each price its own', () => {
    expect(s.map(l => [l.label, l.text])).toEqual([
      ['What we sell for you', 'Something to do'], ['Adult', 'We pay you GH₵150 a person'], ['Whole boat', 'We pay you GH₵900 a group'], ['What is in the price', 'Life jacket, Water'],
      ['When', 'Sat, Sun. 12 places each time'], ['How it is booked', 'They say yes first. We ask at least 1 day before'], ['Where guests meet you', 'The blue gate'], ['Your papers', 'Your licence and your insurance, in date. We hold copies before the first booking']
    ])
    expect(new Set(s.map(l => l.key)).size).toBe(s.length)
  })
  it('a product pays one of the signed prices, for what it is per, or says what was signed (#1381, D538)', () => {
    const p = (over = {}) => ({ priceBasis: 'per_person', netRatePesewas: 15_000, weekendRatePesewas: null, peakRatePesewas: null, publicPricePesewas: null, ...over })
    expect(rateNotSigned(s, p(), false)).toBeNull()
    expect(rateNotSigned(s, p({ priceBasis: 'group', netRatePesewas: 90_000 }), false)).toBeNull()
    const signed = 'GH₵150 a person, or GH₵900 a group'
    // A pesewa out, the other price's number, the same number per something else, and what we'd keep a share of
    for (const over of [{ netRatePesewas: 15_001 }, { netRatePesewas: 14_999 }, { netRatePesewas: 90_000 }, { priceBasis: 'group' }, { netRatePesewas: null, publicPricePesewas: 15_000 }]) expect(rateNotSigned(s, p(over), false), JSON.stringify(over)).toBe(signed)
    // A weekend or peak night's rate is one we pay too
    expect(rateNotSigned(s, p({ weekendRatePesewas: 15_000, peakRatePesewas: 15_000 }), false)).toBeNull()
    expect(rateNotSigned(s, p({ weekendRatePesewas: 18_000 }), false)).toBe(signed)
    expect(rateNotSigned(s, p({ peakRatePesewas: 18_000 }), false)).toBe(signed)
    // On commission we pay a share of the price, whatever rate is left on it from before
    expect(rateNotSigned(s, p({ publicPricePesewas: 10_000 }), true)).toBe(signed)
    // With no price at all the other checks speak
    expect(rateNotSigned(s, p({ netRatePesewas: null }), false)).toBeNull()
  })
  it('has no line for what isn\'t there, and none for papers nobody needs', () => {
    expect(agreementSchedule({ ...pack, included: [], meetingNote: null, meeting: null }, false).map(l => l.key)).toEqual(['sell', 'rate-1', 'rate-2', 'days', 'booking'])
  })
  it('isn\'t the same once a price, a day or a word of it moves', () => {
    expect(sameSchedule(s, agreementSchedule({ ...pack }, true))).toBe(true)
    for (const over of [{ rates: [{ ...pack.rates[0]!, pesewas: 15_001 }, pack.rates[1]!] }, { days: [6] }, { places: 13 }, { included: ['Water'] }, { bookingMode: 'instant' as const }]) expect(sameSchedule(s, agreementSchedule({ ...pack, ...over }, true))).toBe(false)
  })
  it('is signed only with every line ticked, once each, and nothing else', () => {
    const all = s.map(l => l.key)
    expect(tickedAll(s, all)).toBe(true)
    expect(tickedAll(s, [...all].reverse())).toBe(true)
    for (const bad of [[], all.slice(1), [...all, 'extra'], [...all.slice(1), all[1]!]]) expect(tickedAll(s, bad)).toBe(false)
  })
})

describe('what the partner\'s agreement in Catalogue says', () => {
  const same = { cancellationScale: [{ minDaysBefore: 0, partnerKeepsPercent: 100 }, { minDaysBefore: 14, partnerKeepsPercent: 0 }, { minDaysBefore: 7, partnerKeepsPercent: 50 }], ratesFixedUntil: null, guestDataDays: 30 }
  it('is these words\', in whatever order, or it says what isn\'t', () => {
    expect(termsApart('1', same)).toEqual([])
    expect(termsApart('1', { ...same, ratesFixedUntil: '2027-07-31' })).toEqual([])
    expect(termsApart('1', { cancellationScale: [{ minDaysBefore: 0, partnerKeepsPercent: 100 }], ratesFixedUntil: '2027-12-31', guestDataDays: 60 })).toHaveLength(3)
  })
  it('and the words say those numbers', () => {
    const t = AGREEMENT_TEXTS['1']!.clauses.flatMap(c => c.lines).join(' ')
    for (const w of ['until 31 July 2027', '14 days or more before', '7 to 13 days before: we pay you half', 'delete it within 30 days']) expect(t).toContain(w)
  })
})

describe('its fingerprint', () => {
  const a = { version: '1', party: names.party, body: agreementBody('1', names), schedule: agreementSchedule(pack, true) }
  it('is the same however the database hands the row back, and another for any other word', () => {
    expect(agreementHashInput({ ...a, schedule: a.schedule.map(({ key, label, text }) => ({ text, label, key })) })).toBe(agreementHashInput(a))
    for (const over of [{ version: '2' }, { party: 'x' }, { body: `${a.body} ` }, { schedule: a.schedule.slice(1) }]) expect(agreementHashInput({ ...a, ...over })).not.toBe(agreementHashInput(a))
  })
})

describe('who can sign, and when', () => {
  it('takes a name as people have them, and nothing else', () => {
    for (const ok of ['Kofi Mensah', '  Ama   Serwaa-Bonsu ', 'Kwabena Ofɔri', 'O\'Neil J.', 'Ɛfua']) expect(signerName(ok)).toBe(ok.replace(/\s+/g, ' ').trim())
    for (const bad of ['', 'K', '0244123456', 'Kofi 1', '<b>Kofi</b>', 'x'.repeat(101), null, 7]) expect(signerName(bad)).toBeNull()
  })
  it('is off, and the live site needs the lawyer\'s yes beside the switch', () => {
    expect(AGREEMENT_RULES.defaults).toMatchObject({ signing: 'off', lawyer: 'waiting' })
    const on = { signing: 'on', lawyer: 'waiting' } as const
    const yes = { ...on, lawyer: 'yes' } as const
    expect([signingOpen(AGREEMENT_RULES.defaults, false, true), signingOpen(on, false, true), signingOpen(on, true, false), signingOpen(yes, true, false), signingOpen({ signing: 'off', lawyer: 'yes' }, true, false)]).toEqual([false, true, false, true, false])
    // Draft words never open it there, whatever the settings say
    expect(signingOpen(yes, true, true)).toBe(false)
  })
})

describe('the PDF', () => {
  const lines = agreementSchedule({ ...pack, meetingNote: 'gate '.repeat(38).trim() }, true)
  const a = { status: 'countersigned', ticked: lines.map(l => l.key), version: '1', party: names.party, body: agreementBody('1', names), schedule: lines, textHash: 'a'.repeat(64), phone: '+233240000321', seller: names.seller, signedName: 'Kofi Mensah', signedAt: '2027-01-05T10:20:30.000Z', signedOn: 'own', countersignedName: 'Josh O', countersignedAt: '2027-01-06T09:00:00.000Z' }
  const text = agreementLines(a)
  it('has every word, the schedule, both signatures and the fingerprint, inside the page\'s width', () => {
    expect(Math.max(...text.map(l => l.length))).toBeLessThanOrEqual(PDF_LINE)
    const flat = text.join(' ').replace(/\s+/g, ' ')
    for (const p of agreementParts(a.body).parts) for (const l of p.lines) expect(flat).toContain(l)
    for (const l of a.schedule) expect(flat).toContain(`[x] ${l.label}: ${l.text}`)
    expect(flat).toContain('Signed for Kofi\'s Boats: Kofi Mensah 2027-01-05 10:20 GMT, each line of the schedule ticked, confirmed with a code sent to their number ending 321')
    expect(flat).toContain('Signed for Seller Ltd: Josh O 2027-01-06 09:00 GMT')
    expect(flat).toContain(a.textHash)
    expect(flat).not.toContain('+233240000321')
  })
  it('says so while we haven\'t signed', () => {
    expect(agreementLines({ ...a, countersignedName: null, countersignedAt: null }).join(' ')).toContain('Not signed by Seller Ltd yet: it doesn\'t count until it is')
  })
  it('shows a tick only where one was made, and says when it ended unsigned', () => {
    const none = agreementLines({ ...a, status: 'void', ticked: null, signedName: null, signedAt: null, countersignedName: null, countersignedAt: null }).join('\n')
    expect(none).not.toContain('[x]')
    expect(none.match(/\[ \] /g)).toHaveLength(a.schedule.length)
    expect(none).toContain('Ended without a signature of Seller Ltd')
  })
  it('folds a word longer than the line', () => {
    expect(foldLines('x'.repeat(200), 96, '  ').every(l => l.length <= 96)).toBe(true)
  })
})
