/** Build your own (#111): the own day's occasion and words to stops */
import { describe, expect, it } from 'vitest'
import { ADD_KINDS, ownAnchor, ownLink, ownTitle, readOwn } from '../../../layers/catalogue/shared/utils/ownDay'
import { parseAddStops } from '../../../layers/catalogue/shared/utils/planChange'

const THEMES = [
  { slug: 'lake-day-out', status: 'bookable' },
  { slug: 'romantic-weekend', status: 'bookable' },
  { slug: 'team-day-out', status: 'bookable' },
  { slug: 'anniversary-or-birthday', status: 'bookable' },
  { slug: 'graduation', status: 'bookable' },
  { slug: 'funeral-weekend', status: 'bookable' },
  { slug: 'honeymoon', status: 'interest' },
  { slug: 'wellness-reset', status: 'interest' },
  { slug: 'diaspora-homecoming', status: 'interest' }
]

describe('own day', () => {
  it('reads own from the address', () => {
    expect(readOwn('celebrating')).toBe('celebrating')
    expect(readOwn('day')).toBe('day')
    expect(readOwn('1')).toBe('day')
    expect(readOwn('party')).toBeNull()
    expect(readOwn(undefined)).toBeNull()
    expect(readOwn(['work'])).toBeNull()
  })
  it('plans under the first bookable occasion in the mood', () => {
    expect(ownAnchor('celebrating', THEMES)).toBe('anniversary-or-birthday')
    expect(ownAnchor('escaping', THEMES)).toBe('lake-day-out')
    expect(ownAnchor('work', THEMES)).toBe('team-day-out')
    expect(ownAnchor('events', THEMES)).toBe('funeral-weekend')
    expect(ownAnchor('day', THEMES)).toBe('lake-day-out')
  })
  it('falls back to the first bookable occasion, or none', () => {
    const noParty = THEMES.map(t => ['anniversary-or-birthday', 'graduation'].includes(t.slug) ? { ...t, status: 'interest' } : t)
    expect(ownAnchor('celebrating', noParty)).toBe('lake-day-out')
    expect(ownAnchor('celebrating', THEMES.map(t => ({ ...t, status: 'interest' })))).toBeNull()
  })
  it('names the day and links to it', () => {
    expect(ownTitle('celebrating')).toBe('A celebration')
    expect(ownTitle('escaping')).toBe('A getaway')
    expect(ownTitle('work')).toBe('A team day')
    expect(ownTitle('events')).toBe('A family gathering')
    expect(ownTitle('day')).toBe('Your own day')
    expect(ownLink('anniversary-or-birthday', 'celebrating')).toBe('/plan/anniversary-or-birthday?own=celebrating')
  })
  it('groups every kind once for adding', () => {
    const kinds = ADD_KINDS.flatMap(g => g.kinds)
    expect(new Set(kinds).size).toBe(kinds.length)
    expect(kinds.sort()).toEqual(['add_on', 'day_pass', 'experience', 'meal', 'stay_night', 'transfer'])
  })
})

const OPTIONS = [
  { slug: 'accra-return-transfer', name: 'Return transfer from Accra', kind: 'transfer' },
  { slug: 'island-cruise', name: 'Island cruise on the Volta', kind: 'experience' },
  { slug: 'sunset-cruise', name: 'Sunset cruise', kind: 'experience' },
  { slug: 'riverside-lunch', name: 'Riverside lunch', kind: 'meal' },
  { slug: 'chef-dinner', name: 'Private chef dinner', kind: 'meal' },
  { slug: 'celebration-cake', name: 'Celebration cake', kind: 'add_on' }
]

describe('parseAddStops', () => {
  it('reads things to add in the order they were said', () => {
    expect(parseAddStops('a boat cruise, then a long lunch', OPTIONS)).toEqual(['island-cruise', 'riverside-lunch'])
    expect(parseAddStops('sunset cruise and dinner', OPTIONS)).toEqual(['sunset-cruise', 'chef-dinner'])
    expect(parseAddStops('pick up from Accra, the island trip and a cake', OPTIONS)).toEqual(['accra-return-transfer', 'island-cruise', 'celebration-cake'])
  })
  it('picks one option a mention, the best named', () => {
    expect(parseAddStops('a cruise', OPTIONS)).toEqual(['island-cruise'])
    expect(parseAddStops('lunch', OPTIONS)).toEqual(['riverside-lunch'])
  })
  it('leaves out what is already planned and what was refused', () => {
    expect(parseAddStops('a cruise', OPTIONS, new Set(['island-cruise']))).toEqual(['sunset-cruise'])
    expect(parseAddStops('no lunch', OPTIONS)).toEqual([])
    expect(parseAddStops('skip the cruise', OPTIONS)).toEqual([])
  })
  it('adds nothing for dates, groups or other words', () => {
    expect(parseAddStops('6 of us on Saturday', OPTIONS)).toEqual([])
    expect(parseAddStops('by the water', OPTIONS)).toEqual([])
  })
  it('stops at three', () => {
    expect(parseAddStops('transfer, cruise, lunch, cake', OPTIONS)).toHaveLength(3)
  })
})
