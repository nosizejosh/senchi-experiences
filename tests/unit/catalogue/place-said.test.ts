/** Places in the guest's own words (#1270, D470) */
import { describe, expect, it } from 'vitest'
import { matched, placeSaid, placesFor, sayFeel, sayWhen } from '../../../layers/catalogue/app/lib/placeSaid'
import { parseStayWords } from '../../../layers/catalogue/shared/utils/stayWords'
import { parseStayWish } from '../../../layers/catalogue/shared/utils/planChange'
import { TOWNS } from '../../../layers/catalogue/app/lib/ghanaTowns'

const read = (s: string, bare = false) => { const p = placeSaid(s, { bare }); return [p.to?.name ?? null, p.from?.name ?? null, p.rest] }

describe('where to, and where from', () => {
  it('after near, in, at or to; from says where they start', () => {
    expect(read('A quiet weekend near Akosombo')).toEqual(['Akosombo', null, 'A quiet weekend'])
    expect(read('from Kumasi to Senchi, two of us')).toEqual(['Senchi', 'Kumasi', 'two of us'])
    expect(read('a birthday in cape coast next weekend')).toEqual(['Cape Coast', null, 'a birthday next weekend'])
    expect(read('coming from Tema New Town')).toEqual([null, 'Tema New Town', ''])
    expect(read('a day out from Kotoka airport')).toEqual([null, 'Kotoka airport', 'a day out'])
  })
  it('a town by itself only where the box asks where', () => {
    expect(read('Akosombo, from Friday', true)).toEqual(['Akosombo', null, 'from Friday'])
    expect(read('Akosombo, from Friday')).toEqual([null, null, 'Akosombo, from Friday'])
  })
  it('never makes a place of another word', () => {
    for (const s of ['dinner by the lake', 'in May', 'from Friday', 'going home to mum', 'in total', 'what for', 'near me', 'a boat to nowhere']) expect(read(s, true).slice(0, 2), s).toEqual([null, null])
    // Ho, Wa and the like need "in" or "to"
    expect(read('ho ho ho', true)[0]).toBeNull()
    expect(read('a weekend in Ho')[0]).toBe('Ho')
  })
  it('every town is read after "near", whole', () => {
    for (const t of TOWNS) expect(placeSaid(`two nights near ${t.name} for four`).to?.name, t.name).toBe(t.name)
  })
})

it('suggestions keep the words before', () => {
  expect(placesFor('A quiet weekend near ako', 'ako').map(p => p.words)).toEqual(['A quiet weekend near Akosombo'])
  expect(placesFor('near zzz', 'zzz')).toEqual([])
})
it('marks the letters typed', () => {
  expect(matched('Akosombo', 'akos')).toEqual(['', 'Akos', 'ombo'])
  expect(matched('Tema New Town', 'new')).toEqual(['Tema ', 'New', ' Town'])
  expect(matched('Akosombo', 'x(')).toEqual(['Akosombo', '', ''])
})

describe('changing what was said, in the guest\'s own words', () => {
  const o = { today: '2027-01-06', earliest: '2027-01-07', latest: '2027-12-01', weekend: [5, 6], midweek: [2, 3] }
  const day = (s: string) => parseStayWords(placeSaid(s).rest, o)?.date
  it('another day, read back as that day', () => {
    expect(sayWhen('A quiet weekend near Akosombo', 'next weekend')).toBe('A quiet weekend near Akosombo, next weekend')
    expect(sayWhen('A quiet weekend near Akosombo', 'midweek')).toBe('A quiet few days near Akosombo, midweek')
    expect(sayWhen('Two of us next weekend', 'this weekend')).toBe('Two of us, this weekend')
    expect(sayWhen('from Friday', 'midweek')).toBe('midweek')
    for (const said of ['A quiet weekend near Akosombo', 'a birthday on 14 March', 'two nights from Friday near Ho', 'a weekend in March for two', 'lunch tomorrow', 'fri to sun', '12 to 14 february', 'something midweek', 'March 26th for six', 'a boat, this weekend']) {
      expect(day(sayWhen(said, 'this weekend')), said).toBe('2027-01-08')
      expect(day(sayWhen(said, 'next weekend')), said).toBe('2027-01-15')
      expect(day(sayWhen(said, 'midweek')), said).toBe('2027-01-12')
      // Changed twice, and back
      expect(day(sayWhen(sayWhen(said, 'midweek'), 'next weekend')), said).toBe('2027-01-15')
    }
  })
  it('another feel, or none', () => {
    expect(sayFeel('A quiet weekend near Akosombo', 'lively')).toBe('A lively weekend near Akosombo')
    expect(sayFeel('A quiet weekend near Akosombo', null)).toBe('A weekend near Akosombo')
    expect(sayFeel('A boat day', 'quiet')).toBe('A boat day, quiet')
    expect(parseStayWish(sayFeel('peaceful, by the water', 'lively')).feel).toBe('lively')
  })
})
