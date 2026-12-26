/**
 * Shared trip plans (#99, D160): the rules both sides use. Codes, first
 * names, the options an organiser may ask, what settling does to the plan,
 * and how votes are counted.
 */
import { describe, expect, it } from 'vitest'
import { GROUP_CODE, GROUP_CODE_ALPHABET, buildOptions, changeWishes, cleanFirstName, cleanWishes, faceLetters, questionOpen, settlePlan, tally, wishChange, wishLine, type GroupPlanShape } from '../../../layers/groups/shared/utils/groupPlan'

const plan: GroupPlanShape = {
  theme: 'anniversary-birthday',
  name: 'Kojo\'s 30th',
  date: '2027-03-13',
  guests: 8,
  stops: [
    { product: 'transfer-accra-return', label: 'Return transfer from Accra' },
    { product: 'dodi-island-cruise', label: 'Island cruise on the Volta', at: '10:00' },
    { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch' }
  ]
}

describe('codes and names', () => {
  it('the alphabet has no look-alikes and the pattern matches it', () => {
    expect(GROUP_CODE_ALPHABET).not.toMatch(/[01ilo]/)
    expect(GROUP_CODE_ALPHABET).toHaveLength(31)
    expect(GROUP_CODE.test('abcdefghjkmn')).toBe(true)
    expect(GROUP_CODE.test('abcdefghjkm0')).toBe(false)
    expect(GROUP_CODE.test('abcdefghjkm')).toBe(false)
  })
  it('first names are trimmed, 1 to 30 characters, no digits or links', () => {
    expect(cleanFirstName('  Ama   Serwaa ')).toBe('Ama Serwaa')
    expect(cleanFirstName('')).toBeNull()
    expect(cleanFirstName('x'.repeat(31))).toBeNull()
    expect(cleanFirstName('Kojo 024')).toBeNull()
    expect(cleanFirstName('http://x')).toBeNull()
    expect(cleanFirstName('Ɔkɔmfo')).toBe('Ɔkɔmfo')
  })
  it('faces take two letters only when first letters clash', () => {
    const all = ['Akosua', 'Ama', 'Kojo']
    expect(faceLetters('Kojo', all)).toBe('K')
    expect(faceLetters('Akosua', all)).toBe('Ak')
    expect(faceLetters('Ama', all)).toBe('Am')
  })
})

describe('asking the group', () => {
  const cruise = plan.stops[1]!
  it('keep or skip is always two options', () => {
    const r = buildOptions('keep', cruise, {})
    expect('options' in r && r.options.map(o => o.id)).toEqual(['keep', 'skip'])
  })
  it('times: 2 to 4 different valid times, sorted', () => {
    const r = buildOptions('time', cruise, { times: ['14:00', '10:00', '10:00', '25:00'] })
    expect('options' in r && r.options).toEqual([{ id: 't1000', label: '10:00', at: '10:00' }, { id: 't1400', label: '14:00', at: '14:00' }])
    expect('error' in buildOptions('time', cruise, { times: ['10:00'] })).toBe(true)
  })
  it('swap puts the stop itself first when it is not listed', () => {
    const r = buildOptions('swap', cruise, { products: [{ slug: 'resort-day-pass-lunch', label: 'Resort day pass' }] })
    expect('options' in r && r.options.map(o => o.product)).toEqual(['dodi-island-cruise', 'resort-day-pass-lunch'])
    expect('error' in buildOptions('swap', cruise, { products: [] })).toBe(true)
  })
})

describe('settling a question', () => {
  it('a time sets the stop\'s time', () => {
    const r = settlePlan(plan, { stop: 'dodi-island-cruise', kind: 'time', options: [{ id: 't1400', label: '14:00', at: '14:00' }] }, 't1400')
    expect('plan' in r && r.plan.stops[1]).toEqual({ product: 'dodi-island-cruise', label: 'Island cruise on the Volta', at: '14:00' })
  })
  it('a swap puts the other product in the stop\'s place, keeping its time', () => {
    const r = settlePlan(plan, { stop: 'dodi-island-cruise', kind: 'swap', options: [{ id: 'p-dodi-island-cruise', label: 'Cruise', product: 'dodi-island-cruise' }, { id: 'p-resort-day-pass-lunch', label: 'Resort day pass with lunch', product: 'resort-day-pass-lunch' }] }, 'p-resort-day-pass-lunch')
    expect('plan' in r && r.plan.stops.map(s => s.product)).toEqual(['transfer-accra-return', 'resort-day-pass-lunch', 'afrikiko-riverside-lunch'])
    expect('plan' in r && r.plan.stops[1]!.at).toBe('10:00')
  })
  it('a swap to something already in the plan is refused', () => {
    const r = settlePlan(plan, { stop: 'dodi-island-cruise', kind: 'swap', options: [{ id: 'p-x', label: 'Riverside lunch', product: 'afrikiko-riverside-lunch' }] }, 'p-x')
    expect('error' in r).toBe(true)
  })
  it('skip takes the stop out; keep leaves the plan as it was', () => {
    const q = { stop: 'afrikiko-riverside-lunch', kind: 'keep' as const, options: [{ id: 'keep', label: 'Keep' }, { id: 'skip', label: 'Skip' }] }
    const skip = settlePlan(plan, q, 'skip')
    expect('plan' in skip && skip.plan.stops).toHaveLength(2)
    const keep = settlePlan(plan, q, 'keep')
    expect('plan' in keep && keep.plan).toEqual(plan)
  })
  it('the only stop can\'t be skipped, and a stop no longer there is an error', () => {
    const one = { ...plan, stops: [plan.stops[0]!] }
    expect('error' in settlePlan(one, { stop: 'transfer-accra-return', kind: 'keep', options: [{ id: 'skip', label: 'Skip' }] }, 'skip')).toBe(true)
    expect('error' in settlePlan(plan, { stop: 'gone', kind: 'keep', options: [{ id: 'keep', label: 'Keep' }] }, 'keep')).toBe(true)
  })
})

describe('counting votes', () => {
  const options = [{ id: 't1000', label: '10:00' }, { id: 't1400', label: '14:00' }]
  it('counts each option, either on its own, and names a single leader', () => {
    expect(tally(options, [{ option: 't1400' }, { option: 't1400' }, { option: 't1000' }, { option: 'either' }, { option: 'gone' }]))
      .toEqual({ counts: { t1000: 1, t1400: 2 }, either: 1, leading: 't1400' })
  })
  it('a tie or no votes has no leader', () => {
    expect(tally(options, [{ option: 't1400' }, { option: 't1000' }]).leading).toBeNull()
    expect(tally(options, []).leading).toBeNull()
  })
  it('a question is open until settled, withdrawn or past its closing time', () => {
    const now = Date.parse('2027-02-26T12:00:00Z')
    expect(questionOpen({ settledOption: null, withdrawn: false, closesAt: null }, now)).toBe(true)
    expect(questionOpen({ settledOption: 't1400', withdrawn: false, closesAt: null }, now)).toBe(false)
    expect(questionOpen({ settledOption: null, withdrawn: true, closesAt: null }, now)).toBe(false)
    expect(questionOpen({ settledOption: null, withdrawn: false, closesAt: '2027-02-26T11:59:00Z' }, now)).toBe(false)
    expect(questionOpen({ settledOption: null, withdrawn: false, closesAt: '2027-02-26T18:00:00Z' }, now)).toBe(true)
  })
})

describe('wishes for the host (#868, D377)', () => {
  it('keeps a wish for the whole trip and one for a gap, tidied, once each', () => {
    expect(cleanWishes([{ at: '', text: ' A cot,  please ' }, { at: '15:00', text: 'A nap' }, { at: '', text: 'A cot, please' }])).toEqual([{ at: '', text: 'A cot, please' }, { at: '15:00', text: 'A nap' }])
    expect(cleanWishes([{ at: '25:99', text: 'Late' }])).toEqual([{ at: '', text: 'Late' }])
  })
  it('takes no more than ten, 200 characters each, and nothing that is no wish', () => {
    expect(cleanWishes(Array.from({ length: 12 }, (_, i) => ({ at: '', text: `${'x'.repeat(250)}${i}` })))).toHaveLength(1)
    expect(cleanWishes(Array.from({ length: 12 }, (_, i) => ({ at: '', text: `Wish ${i}` })))).toHaveLength(10)
    expect(cleanWishes(undefined)).toEqual([])
    expect(cleanWishes('A cot')).toEqual([])
    expect(cleanWishes([null, 3, { text: 4 }, { at: '10:00' }])).toEqual([])
  })
  it('leaves out one that holds a card number', () => {
    expect(cleanWishes([{ at: '', text: 'card 4111 1111 1111 1111' }, { at: '', text: 'A cot' }])).toEqual([{ at: '', text: 'A cot' }])
  })
  it('an organiser sends what they changed, so an older page undoes nothing', () => {
    const cot = { at: '', text: 'A cot' }
    const nap = { at: '15:00', text: 'A nap' }
    const drums = { at: '', text: 'Drums' }
    expect(wishChange([cot], [cot])).toBeUndefined()
    expect(wishChange([cot], [nap])).toEqual({ add: [nap], remove: [cot] })
    const stored = changeWishes(null, { add: [cot] }, 'ama')
    expect(stored).toEqual([{ ...cot, by: 'ama' }])
    // Kwame's page opened with the cot; Ama's phone has added drums since. He adds a nap
    const more = changeWishes([...stored!, { ...drums, by: 'ama' }], wishChange([cot], [cot, nap]), 'kwame')
    expect(more).toEqual([{ ...cot, by: 'ama' }, { ...drums, by: 'ama' }, { ...nap, by: 'kwame' }])
    // One he still has on his page, taken off meanwhile (its writer left), doesn't come back
    expect(changeWishes(null, wishChange([cot], [cot, nap]), 'kwame')).toEqual([{ ...nap, by: 'kwame' }])
    expect(changeWishes(stored, { remove: [cot] }, 'kwame')).toBeNull()
    // Written again by someone else, it stays its first writer's
    expect(changeWishes(stored, { add: [cot] }, 'kwame')).toEqual(stored)
    expect(changeWishes(stored, 'nonsense', 'kwame')).toEqual(stored)
  })
  it('a very long list is not read to its end', () => {
    const many = Array.from({ length: 200_000 }, (_, i) => ({ at: '', text: `w${i}` }))
    const t = performance.now()
    expect(cleanWishes(many)).toHaveLength(10)
    expect(performance.now() - t).toBeLessThan(200)
  })
  it('reads as the planner sends it', () => {
    expect([{ at: '', text: 'A cot' }, { at: '15:00', text: 'A nap' }].map(wishLine)).toEqual(['A cot', '15:00 A nap'])
  })
})
