/** The chat start (#111): questions, tiles and names */
import { describe, expect, it } from 'vitest'
import { chatQuestion, chatSteps, dayName, feelTiles, groupTiles, whatTiles, whenTiles } from '../../../layers/catalogue/shared/utils/planChat'

describe('chatSteps', () => {
  it('asks what for only on an own day, and how many only with a choice', () => {
    expect(chatSteps({ own: true, min: 1, max: 10 })).toEqual(['what', 'when', 'who', 'feel'])
    expect(chatSteps({ own: false, min: 1, max: 10 })).toEqual(['when', 'who', 'feel'])
    expect(chatSteps({ own: false, min: 2, max: 2 })).toEqual(['when', 'feel'])
  })
})

describe('chatQuestion', () => {
  it('asks by mood and step', () => {
    expect(chatQuestion('what', { own: 'celebrating', occasion: 'x', first: true })).toBe('Lovely. What are we celebrating?')
    expect(chatQuestion('when', { own: null, occasion: 'lake day-out', first: true })).toBe('Let\'s plan your lake day-out. Which day?')
    expect(chatQuestion('when', { own: 'escaping', occasion: 'x', first: false })).toBe('Which day?')
    expect(chatQuestion('feel', { own: 'escaping', occasion: 'x', first: false, empty: true })).toBe('What should the day have?')
    expect(chatQuestion('feel', { own: null, occasion: 'x', first: false })).toBe('Anything to add?')
    expect(chatQuestion('feel', { own: null, occasion: 'x', first: false, added: true })).toBe('Anything else?')
  })
})

describe('tiles', () => {
  it('ends "what for" with the guest\'s own words', () => {
    const t = whatTiles('celebrating')
    expect(t.map(x => x.label)).toEqual(['A birthday', 'An anniversary', 'A graduation', 'Something else'])
    expect(t.at(-1)!.name).toBeNull()
  })
  it('offers the coming Saturday, the next and the calendar', () => {
    expect(whenTiles('2026-12-06').map(x => x.date)).toEqual(['2026-12-12', '2026-12-19', null]) // a Sunday
    expect(whenTiles('2026-12-12').map(x => x.date)).toEqual(['2026-12-12', '2026-12-19', null]) // a Saturday: today (#858)
    expect(whenTiles('2026-12-12', undefined, 1).map(x => x.date)).toEqual(['2026-12-19', '2026-12-26', null]) // with a day's notice: the next one
    expect(whenTiles('2026-12-11')[0]!.date).toBe('2026-12-12') // a Friday
  })
  it('offers the occasion\'s own day: Tuesday for a business trip, Friday for a romantic weekend (#167)', () => {
    expect(whenTiles('2026-12-06', 2).map(x => [x.label, x.date])).toEqual([['This Tuesday', '2026-12-08'], ['Next Tuesday', '2026-12-15'], ['Pick a date', null]])
    expect(whenTiles('2026-12-06', 5).map(x => [x.label, x.date])).toEqual([['This Friday', '2026-12-11'], ['Next Friday', '2026-12-18'], ['Pick a date', null]])
    expect(whenTiles('2026-12-06', 5)[0]!.date).toBe('2026-12-11')
    expect(whenTiles('2026-12-06', undefined)[0]!.label).toBe('This Saturday')
  })
  it('fits group tiles to the occasion', () => {
    expect(groupTiles(1, 10).map(x => x.label)).toEqual(['Just me', 'Two of us', '3 to 5', '6 to 10'])
    expect(groupTiles(10, 40).map(x => x.label)).toEqual(['10 of us', '11 to 20', '21 to 40'])
    expect(groupTiles(2, 10).map(x => x.label)).toEqual(['Two of us', '3 to 5', '6 to 10'])
    expect(groupTiles(1, 200).map(x => [x.from, x.to])).toEqual([[1, 1], [2, 2], [3, 5], [6, 200]])
    expect(groupTiles(1, 6).map(x => x.label)).toEqual(['Just me', 'Two of us', '3 to 5', '6 of us'])
  })
})

const OPTIONS = [
  { slug: 'transfer', name: 'Return transfer from Accra', kind: 'transfer' as const },
  { slug: 'cruise', name: 'Island cruise on the Volta', kind: 'experience' as const },
  { slug: 'pass', name: 'Resort day pass', kind: 'day_pass' as const },
  { slug: 'lunch', name: 'Riverside lunch', kind: 'meal' as const },
  { slug: 'cake', name: 'Celebration cake', kind: 'add_on' as const },
  { slug: 'lodge', name: 'Lodge night', kind: 'stay_night' as const }
]

describe('feelTiles', () => {
  it('offers one thing per kind, Surprise me on an empty own day, and That\'s it', () => {
    const t = feelTiles({ options: OPTIONS, inPlan: new Set(), surprise: true })
    expect(t.map(x => x.label)).toEqual(['Surprise me', 'Something to do', 'Food', 'A special touch', 'That\'s it'])
    expect(t.find(x => x.label === 'Something to do')!.product).toBe('cruise')
  })
  it('prefers the occasion\'s own and leaves out what is planned', () => {
    const t = feelTiles({ options: OPTIONS, inPlan: new Set(['cruise', 'transfer']), prefer: ['pass'] })
    expect(t.map(x => x.sub)).toEqual(['Resort day pass', 'Riverside lunch', 'Celebration cake', 'Show me my day'])
  })
  it('offers a driver when nothing else is left', () => {
    const t = feelTiles({ options: OPTIONS, inPlan: new Set(['cruise', 'pass', 'lunch', 'cake']) })
    expect(t.map(x => x.label)).toEqual(['A driver from Accra', 'That\'s it'])
  })
})

describe('dayName', () => {
  it('makes a short name from the guest\'s words', () => {
    expect(dayName('kojo\'s 30th!')).toBe('Kojo\'s 30th')
    expect(dayName(' ')).toBeNull()
    expect(dayName('a very long description of what we are planning for the whole family')).toBe('A very long description of what we are…')
  })
})
