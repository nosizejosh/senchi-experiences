/** Occasions by mood and the first keyword planner step (#112, #111) */
import { describe, expect, it } from 'vitest'
import { OCCASION_MOOD, moodOf, suggestOccasions } from '../../../layers/themes/shared/utils/occasions'
import seeds from '../../../seeds/themes.json'

const all = ((seeds as { themes?: { slug: string }[] }).themes ?? (seeds as unknown as { slug: string }[])).map(t => t.slug)

describe('moods', () => {
  it('places every seeded occasion', () => {
    for (const slug of all) expect(OCCASION_MOOD[slug], slug).toBeDefined()
  })
  it('keeps funerals and homecomings out of escaping and celebrating', () => {
    expect(moodOf('funeral-weekend')).toBe('events')
    expect(moodOf('diaspora-homecoming')).toBe('events')
    expect(moodOf('something-new')).toBe('escaping')
  })
  it('groups work trips and team days together', () => {
    expect(moodOf('business-trip')).toBe('work')
    expect(moodOf('team-day-out')).toBe('work')
  })
})

describe('suggestOccasions', () => {
  it('reads a birthday by the water', () => {
    expect(suggestOccasions("It's Kojo's 30th, about eight of us, by the water", all)[0]).toBe('anniversary-or-birthday')
  })
  it('reads a team day', () => {
    expect(suggestOccasions('a day out for my team of 25 colleagues', all)[0]).toBe('team-day-out')
  })
  it('reads a quiet weekend for two', () => {
    expect(suggestOccasions('a quiet romantic weekend for two', all)[0]).toBe('romantic-weekend')
  })
  it('handles a funeral gently and alone', () => {
    expect(suggestOccasions('rooms for the family for a funeral in Akosombo', all)[0]).toBe('funeral-weekend')
  })
  it('only suggests available occasions, at most three', () => {
    expect(suggestOccasions('birthday party celebration', ['lake-day-out'])).toEqual([])
    expect(suggestOccasions('lake boat birthday team wedding funeral', all).length).toBe(3)
  })
  it('matches word starts, not inside words', () => {
    expect(suggestOccasions('celebrated', all)).toContain('anniversary-or-birthday')
    expect(suggestOccasions('update', all)).toEqual([])
  })
  it('breaks a tie towards why the guest is coming (#305)', () => {
    expect(suggestOccasions("A boat day for my brother's 40th", all).slice(0, 2)).toEqual(['anniversary-or-birthday', 'lake-day-out'])
    expect(suggestOccasions('a boat trip', all)[0]).toBe('lake-day-out')
  })
  it('says nothing for empty input', () => {
    expect(suggestOccasions('  ', all)).toEqual([])
  })
})

describe('quiet occasions and the up-front total', async () => {
  const { isQuiet, perPersonTotal } = await import('../../../layers/themes/shared/utils/occasions')
  it('keeps the funeral weekend quiet and nothing else', () => {
    expect(isQuiet('funeral-weekend')).toBe(true)
    expect(isQuiet('diaspora-homecoming')).toBe(false)
  })
  it('totals a day only when every stop is priced per person', () => {
    expect(perPersonTotal([{ guestPricePesewas: 41100, priceBasis: 'per_person' }, { guestPricePesewas: 41100, priceBasis: 'per_person' }])).toBe(82200)
    expect(perPersonTotal([{ guestPricePesewas: 41100, priceBasis: 'per_person' }, { guestPricePesewas: 140800, priceBasis: 'car' }])).toBeNull()
    expect(perPersonTotal([{ guestPricePesewas: null, priceBasis: 'per_person' }])).toBeNull()
    expect(perPersonTotal([])).toBeNull()
  })
})
