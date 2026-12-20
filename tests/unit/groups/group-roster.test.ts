/**
 * Who is coming (#100, D176): the group size as people join and drop out,
 * each stop's headcount from people's choices, and each person's part of
 * the price, which always adds up to the total.
 */
import { describe, expect, it } from 'vitest'
import { applyRoster, cleanNote, partsByChoices, plannerView, shareOut, sizeAfter } from '../../../layers/groups/shared/utils/groupRoster'
import type { GroupPlanShape } from '../../../layers/groups/shared/utils/groupPlan'

const plan: GroupPlanShape = {
  theme: 'lake-day-out',
  date: '2027-03-13',
  guests: 6,
  stops: [
    { product: 'transfer-accra-return', label: 'Return transfer from Accra' },
    { product: 'dodi-island-cruise', label: 'Island cruise on the Volta', at: '10:00' },
    { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch' }
  ]
}
const none = new Set<string>()

describe('the group size', () => {
  it('joining fills an unnamed place, then adds one', () => {
    expect(sizeAfter(6, 0, 1)).toBe(6)
    expect(sizeAfter(6, 5, 6)).toBe(6)
    // The list's limit is System → Groups and split payment's (#662): 200 by default
    expect(sizeAfter(200, 200, 201)).toBe(200)
    expect(sizeAfter(20, 20, 21, 20)).toBe(20)
    expect(sizeAfter(6, 6, 7)).toBe(7)
    expect(sizeAfter(200, 200, 201)).toBe(200)
  })
  it('dropping out takes the place away, never below the names left or 1', () => {
    expect(sizeAfter(6, 3, 2)).toBe(5)
    expect(sizeAfter(1, 1, 0)).toBe(1)
    expect(sizeAfter(3, 3, 2)).toBe(2)
  })
})

describe('headcounts from choices', () => {
  it('an empty list keeps the planner\'s counts on stops that aren\'t stays', () => {
    const withCount = { ...plan, stops: plan.stops.map(s => s.product === 'dodi-island-cruise' ? { ...s, guests: 4 } : s) }
    const r = applyRoster(withCount, [], none)
    expect('plan' in r && r.plan.stops.map(s => [s.guests, s.planned])).toEqual([[undefined, null], [4, 4], [undefined, null]])
  })
  it('an empty list still keeps split rooms adding up when the group shrinks', () => {
    const stays = new Set(['lodge-a', 'lodge-b'])
    const p: GroupPlanShape = { ...plan, guests: 5, nights: 1, stops: [{ product: 'lodge-a', label: 'Lodge A', guests: 4 }, { product: 'lodge-b', label: 'Lodge B', guests: 2 }] }
    const r = applyRoster(p, [], stays)
    expect('plan' in r && r.plan.stops.map(s => s.guests)).toEqual([3, 2])
  })
  it('a stop is for the group less those who skip it; no count when nobody does', () => {
    const r = applyRoster(plan, [{ id: 'a', skips: ['dodi-island-cruise'] }, { id: 'b', skips: ['dodi-island-cruise', 'afrikiko-riverside-lunch'] }, { id: 'c', skips: [] }], none)
    expect('plan' in r && r.plan.stops.map(s => s.guests)).toEqual([undefined, 4, 5])
    expect('plan' in r && r.plan.guests).toBe(6)
  })
  it('a stop the planner kept for part of the group: names fill its places first, never raising it by themselves', () => {
    const lunchFor2 = { ...plan, stops: plan.stops.map(s => s.product === 'afrikiko-riverside-lunch' ? { ...s, guests: 2 } : s) }
    const count = (people: Array<{ id: string, skips: string[] }>, p = lunchFor2) => {
      const r = applyRoster(p, people, none)
      return 'plan' in r ? r.plan.stops[2]!.guests : r.error
    }
    expect(count([{ id: 'ama', skips: [] }])).toBe(2)
    expect(count([{ id: 'ama', skips: ['afrikiko-riverside-lunch'] }])).toBe(2)
    expect(count([{ id: 'a', skips: [] }, { id: 'b', skips: [] }, { id: 'c', skips: [] }])).toBe(3)
    // Applied twice, the planner's count is kept, not the list's
    const once = applyRoster(lunchFor2, [{ id: 'a', skips: [] }, { id: 'b', skips: [] }, { id: 'c', skips: [] }], none)
    expect('plan' in once && once.plan.stops[2]!.planned).toBe(2)
    expect('plan' in once && count([{ id: 'a', skips: [] }], once.plan)).toBe(2)
  })
  it('the planner sees its own counts, not the list\'s', () => {
    const r = applyRoster({ ...plan, stops: plan.stops.map(s => s.product === 'afrikiko-riverside-lunch' ? { ...s, guests: 2 } : s) }, [{ id: 'a', skips: ['dodi-island-cruise'] }], none)
    expect('plan' in r && plannerView(r.plan).stops.map(s => s.guests)).toEqual([undefined, undefined, 2])
    expect('plan' in r && r.plan.stops.map(s => s.guests)).toEqual([undefined, 5, 2])
  })
  it('a stop nobody would go to is refused', () => {
    const small = { ...plan, guests: 2 }
    const r = applyRoster(small, [{ id: 'a', skips: ['dodi-island-cruise'] }, { id: 'b', skips: ['dodi-island-cruise'] }], none)
    expect(r).toEqual({ error: 'Someone has to go to Island cruise on the Volta, or ask the group whether to skip it.' })
  })
  it('stays are never skipped, and rooms split over the group still add up to it', () => {
    const stays = new Set(['lodge-a', 'lodge-b'])
    const p: GroupPlanShape = { ...plan, guests: 7, nights: 1, stops: [{ product: 'lodge-a', label: 'Lodge A', guests: 4 }, { product: 'lodge-b', label: 'Lodge B', guests: 2 }, plan.stops[1]!] }
    const grown = applyRoster(p, [{ id: 'a', skips: ['lodge-a'] }], stays)
    expect('plan' in grown && grown.plan.stops.map(s => s.guests)).toEqual([4, 3, undefined])
    const shrunk = applyRoster({ ...p, guests: 3 }, [{ id: 'a', skips: [] }], stays)
    expect('plan' in shrunk && shrunk.plan.stops.map(s => s.guests)).toEqual([1, 2, undefined])
    expect(applyRoster({ ...p, guests: 1 }, [{ id: 'a', skips: [] }], stays)).toEqual({ error: 'The plan has more rooms than people. Take a room off in the planner first.' })
  })
})

describe('each person\'s part', () => {
  it('shares to the pesewa, the first getting the remainder', () => {
    expect(shareOut(1000, 3)).toEqual([334, 333, 333])
    expect(shareOut(5, 0)).toEqual([])
  })
  it('a stop is shared by the people on it and the unnamed places; everything adds up', () => {
    const lines = [
      { product: 'transfer-accra-return', amountPesewas: 140_800 },
      { product: 'dodi-island-cruise', amountPesewas: 4 * 41_100 },
      { product: 'afrikiko-riverside-lunch', amountPesewas: null }
    ]
    const people = [{ id: 'ama', skips: [] }, { id: 'kwame', skips: ['dodi-island-cruise'] }, { id: 'esi', skips: ['dodi-island-cruise'] }]
    const r = partsByChoices(lines, people, 6, none)
    // Transfer over 6 places; cruise over Ama and the 3 unnamed
    expect(r.parts).toEqual({ ama: 23_467 + 41_100, kwame: 23_467, esi: 23_467 })
    expect(r.unnamed).toBe(3)
    expect(r.unnamedPesewas).toBe(23_467 + 2 * 23_466 + 3 * 41_100)
    expect(r.unpriced).toBe(1)
    expect(Object.values(r.parts).reduce((n, x) => n + x, 0) + r.unnamedPesewas).toBe(140_800 + 4 * 41_100)
  })
  it('a stop the planner kept small is shared by the people and unnamed places on it only', () => {
    const stops = [{ product: 'lunch', guests: 2, planned: 2 }]
    const r = partsByChoices([{ product: 'lunch', amountPesewas: 50_000 }], [{ id: 'ama', skips: [] }, { id: 'kwame', skips: ['lunch'] }], 6, none, stops)
    expect(r.parts).toEqual({ ama: 25_000, kwame: 0 })
    expect(r.unnamedPesewas).toBe(25_000)
  })
  it('stays are shared by everyone, even someone who asked to skip one', () => {
    const r = partsByChoices([{ product: 'lodge-a', amountPesewas: 90_001 }], [{ id: 'a', skips: ['lodge-a'] }, { id: 'b', skips: [] }], 2, new Set(['lodge-a']))
    expect(r.parts).toEqual({ a: 45_001, b: 45_000 })
  })
  it('a stop everyone skips is still shared by all, so nothing is lost', () => {
    const r = partsByChoices([{ product: 'x', amountPesewas: 100 }], [{ id: 'a', skips: ['x'] }], 1, none)
    expect(r.parts).toEqual({ a: 100 })
  })
})

describe('notes', () => {
  it('trimmed and short; links and markup refused; empty is none', () => {
    expect(cleanNote('  no   fish ')).toBe('no fish')
    expect(cleanNote('')).toBeNull()
    expect(cleanNote('x'.repeat(201))).toBe(false)
    expect(cleanNote('see https://x.y')).toBe(false)
    expect(cleanNote('<b>hi</b>')).toBe(false)
    expect(cleanNote('call me on 024 412 3456')).toBe(false)
    expect(cleanNote('+233-24-412-3456')).toBe(false)
    expect(cleanNote('arriving 14:30, 2 kids')).toBe('arriving 14:30, 2 kids')
  })
})
