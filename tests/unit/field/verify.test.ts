import { describe, expect, it } from 'vitest'
import { listingProblems } from '../../../layers/catalogue/shared/utils/partnerListing'
import { emptyPack, type PackView } from '../../../layers/field/shared/utils/packs'
import { askedOf, backWords, CALL_KEYS, callScript, CHECKLIST, hoursBetween, isPackLate, judgeTest, listingFromPack, listingRates, middle, packGaps, waitsFrom, waitWords, whyNotListed, type TestAnswer, type TestKey, type Waits } from '../../../layers/field/shared/utils/verify'
import { VERIFY_RULES } from '../../../layers/field/shared/utils/verifyRules'

const rules = VERIFY_RULES.defaults
const boat: PackView = { ...emptyPack('water'), kind: 'experience', bookingMode: 'on_request', outing: 'water', rates: [{ label: 'The boat', pesewas: 60_000, basis: 'group' }, { label: 'Adult', pesewas: 15_050, basis: 'per_person' }, { label: 'Pick-up', pesewas: 9_000, basis: 'car' }], included: ['Life jackets', 'Water'], days: [0, 6], places: 12, noticeHours: 24, meeting: { lat: 6.2, lng: 0.09 }, meetingNote: 'By the blue gate', status: 'submitted', submittedAt: '2026-12-28T09:00:00.000Z' }
const all = (outing: PackView['outing'], over: Partial<Record<TestKey, TestAnswer>> = {}) => ({ ...Object.fromEntries(askedOf(outing, rules).map(i => [i.key, 'yes' as const])), ...over })

describe('the call (#1106, D456)', () => {
  it('reads out the pack\'s own prices, days, places and notice', () => {
    const s = callScript({ site: 'Site', business: 'Volta Boats', scout: 'Ama', pack: boat })
    expect(s.map(p => p.key)).toEqual(['hello', 'rates', 'days', 'agreed', 'bye'])
    expect(s[0]!.say).toContain('Ama visited you at Volta Boats')
    expect(s[1]!.read).toEqual(['The boat: GH₵600 a group', 'Adult: GH₵150.50 a person', 'Pick-up: GH₵90 a car'])
    expect(s[2]!.read).toEqual(['Sat, Sun', '12 people each time', '1 day before'])
  })
  it('begins with how we heard of them, when a tip did it and nobody has said so (#1110, D507)', () => {
    const say = (heard?: string) => callScript({ site: 'Site', business: 'X', scout: 'Ama', heard, pack: boat })[0]!.say
    expect(say('We heard of you from somebody.')).toContain('calling from Site. We heard of you from somebody. Ama visited you')
    expect(say()).toContain('calling from Site. Ama visited you')
  })
  it('asks for a yes to each point it keeps, and a pack that says nothing has nothing to read', () => {
    const s = callScript({ site: 'Site', business: 'X', scout: null, pack: emptyPack() })
    expect(s.filter(p => (CALL_KEYS as string[]).includes(p.key)).map(p => p.key)).toEqual(CALL_KEYS)
    expect(s.flatMap(p => p.read)).toEqual(['Prices', 'Days', 'Places', 'Notice'].map(w => `${w}: not in the pack. Ask them.`))
    expect(callScript({ site: 'Site', business: 'X', scout: null, pack: { ...boat, noticeHours: 0 } })[2]!.read[2]).toBe('Same day')
  })
  it('asks about the price the scout wrote down: what a guest pays them, not what they charge us', () => {
    expect(callScript({ site: 'Site', business: 'X', scout: null, pack: boat })[1]!.say).toContain('what a guest pays you today')
  })
})

describe('the test in person', () => {
  it('asks a boat all eleven, a tour no life jackets, and anything else no papers', () => {
    expect(askedOf('water', rules).map(i => i.key)).toEqual(CHECKLIST.map(i => i.key))
    expect(CHECKLIST).toHaveLength(11)
    expect(askedOf('tour', rules).map(i => i.key)).not.toContain('lifejackets')
    expect(askedOf('tour', rules).map(i => i.key)).toContain('papers')
    expect(askedOf('neither', rules)).toHaveLength(9)
    expect(askedOf(null, rules)).toHaveLength(11)
  })
  it('what must pass is what Josh chose: safety, what was promised, and sending a guest', () => {
    expect(askedOf('water', rules).filter(i => i.must).map(i => i.key)).toEqual(['lifejackets', 'equipment', 'safety', 'papers', 'included', 'price', 'send'])
  })
  it('no setting takes the safety lines off', () => {
    const off = { ...rules, ...Object.fromEntries(CHECKLIST.map(i => [i.key, 'noted'])) }
    expect(askedOf('water', off).filter(i => i.must).map(i => i.key)).toEqual(['lifejackets', 'equipment', 'safety', 'papers'])
    expect(judgeTest('water', off, all('water', { lifejackets: 'no', price: 'no' }))).toEqual({ missing: [], failed: ['lifejackets'], noted: ['price'] })
  })
  it('a no to a must sends it back; any other no is only written down', () => {
    expect(judgeTest('water', rules, all('water'))).toEqual({ missing: [], failed: [], noted: [] })
    expect(judgeTest('water', rules, all('water', { ontime: 'no', toilet: 'no' }))).toEqual({ missing: [], failed: [], noted: ['ontime', 'toilet'] })
    expect(judgeTest('water', rules, all('water', { papers: 'no' })).failed).toEqual(['papers'])
  })
  it('"doesn\'t apply" is no answer on a boat, nor to what always applies', () => {
    expect(judgeTest('water', rules, all('water', { equipment: 'na' })).missing).toEqual(['equipment'])
    expect(judgeTest('neither', rules, all('neither', { equipment: 'na', safety: 'na' }))).toEqual({ missing: [], failed: [], noted: [] })
    expect(judgeTest('neither', rules, all('neither', { price: 'na' })).missing).toEqual(['price'])
  })
  it('every line has its settings row or is fixed, and words for the scout', () => {
    for (const i of CHECKLIST) {
      expect(VERIFY_RULES.fields.some(f => f.key === i.key), i.key).toBe(!i.fixed)
      expect(backWords([i.key]), i.key).toEqual([i.back])
    }
    expect(backWords(['rates', 'gone-since'])).toEqual(['The prices weren\'t right'])
  })
  it('says how late is still on time', () => {
    expect(askedOf('water', rules).find(i => i.key === 'ontime')!.ask).toBe('It started no more than 15 minutes late')
    expect(askedOf('water', { ...rules, lateMinutes: 0 }).find(i => i.key === 'ontime')!.ask).toBe('It started at the time agreed')
  })
})

describe('time waiting', () => {
  const at = (over: Partial<Waits>): Waits => ({ stage: 'call', sentAt: '2026-12-28T09:00:00Z', calledAt: null, endedAt: null, listed: false, ...over })
  it('is since it was sent, then since the call, then since it passed', () => {
    expect(waitsFrom(at({}))).toBe('2026-12-28T09:00:00Z')
    expect(waitsFrom(at({ stage: 'test', calledAt: '2026-12-29T09:00:00Z' }))).toBe('2026-12-29T09:00:00Z')
    expect(waitsFrom(at({ stage: 'passed', endedAt: '2026-12-30T09:00:00Z' }))).toBe('2026-12-30T09:00:00Z')
    for (const done of [at({ stage: 'passed', endedAt: '2026-12-30T09:00:00Z', listed: true }), at({ stage: 'returned' }), at({ stage: 'taken_back' })]) expect(waitsFrom(done)).toBeNull()
  })
  it('is late once the days in the settings are up, to the hour', () => {
    expect(isPackLate(at({}), rules, '2026-12-30T08:59:00Z')).toBe(false)
    expect(isPackLate(at({}), rules, '2026-12-30T09:00:00Z')).toBe(true)
    expect(isPackLate(at({ stage: 'test', calledAt: '2026-12-28T10:00:00Z' }), rules, '2027-01-11T09:00:00Z')).toBe(false)
    expect(isPackLate(at({ stage: 'passed', endedAt: '2026-01-01T09:00:00Z' }), rules, '2026-12-30T09:00:00Z')).toBe(false)
  })
  it('in words, and the middle of several', () => {
    expect([0, 1, 47, 48, 80].map(waitWords)).toEqual(['Less than an hour', '1 hour', '47 hours', '2 days', '3 days'])
    expect(hoursBetween('2026-12-30T10:00:00Z', '2026-12-30T09:00:00Z')).toBe(0)
    expect([middle([]), middle([5]), middle([9, 1, 4]), middle([1, 4])]).toEqual([null, 5, 4, 3])
  })
})

describe('the draft product', () => {
  const given = { name: ' Sunset boat ', description: 'An hour on the water as the sun goes down, with a guide who knows the birds.', rate: 1, groups: 1, excluded: ['Drinks'], alsoIncluded: [], bring: [], meetingPoint: 'By the blue gate', durationMinutes: 60, minGuests: 1, maxGuests: 12, times: ['16:30', '09:00', '16:30'], outdoors: true }
  it('keeps the pack\'s price, days, places, notice and what is included, to the letter', () => {
    const d = listingFromPack(boat, given)!
    expect(d).toMatchObject({ name: 'Sunset boat', pricePesewas: 15_050, priceBasis: 'per_person', included: boat.included, days: [0, 6], places: 12, noticeHours: 24, times: ['09:00', '16:30'], kind: 'experience' })
    expect(listingProblems(d, 'new')).toEqual([])
  })
  it('what else is included goes after the pack\'s own, once; what to bring ends what guests do (#1104)', () => {
    const d = listingFromPack(boat, { ...given, alsoIncluded: ['A snack', 'water', 'a snack'], bring: ['A hat', 'dry clothes'] })!
    expect(d.included).toEqual(['Life jackets', 'Water', 'A snack'])
    expect(d.description).toBe(`${given.description}\n\nBring: A hat, dry clothes.`)
    expect(listingFromPack(boat, given)!.description).toBe(given.description)
  })
  it('a price a group sells groups: the boat once at each time, however many people it holds', () => {
    expect(listingFromPack(boat, { ...given, rate: 0 })).toMatchObject({ priceBasis: 'group', pricePesewas: 60_000, places: 1 })
    expect(listingFromPack(boat, { ...given, rate: 0, groups: 3 })!.places).toBe(3)
    expect(listingFromPack(boat, { ...given, groups: 3 })!.places).toBe(12)
  })
  it('a pack that doesn\'t say the days, places or notice makes no draft: nothing is filled in for them', () => {
    expect(packGaps(boat)).toBeNull()
    expect(packGaps({ ...boat, noticeHours: 0 })).toBeNull()
    expect(packGaps({ ...boat, noticeHours: null, days: [] })).toBe('The pack doesn\'t say the days, or the notice they need. Send it back to the scout for that.')
    expect(listingFromPack({ ...boat, noticeHours: null }, given)).toBeNull()
  })
  it('offers only prices a listing can carry', () => {
    expect(listingRates(boat).map(r => r.at)).toEqual([0, 1])
    expect(listingFromPack(boat, { ...given, rate: 2 })).toBeNull()
    expect(listingFromPack(boat, { ...given, rate: 9 })).toBeNull()
  })
  it('a stay, a day pass or a car is added by hand', () => {
    expect(whyNotListed(boat)).toBeNull()
    expect(whyNotListed({ ...boat, kind: 'stay_night' })).toContain('A night\'s stay has terms of its own')
    expect(whyNotListed({ ...boat, rates: [boat.rates[2]!] })).toContain('no price for a person or a group')
    expect(listingFromPack({ ...boat, kind: 'transfer' }, given)).toBeNull()
  })
})
