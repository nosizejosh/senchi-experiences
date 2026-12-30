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
  it('a town by itself first, or anywhere where the box asks where', () => {
    for (const bare of [true, false]) expect(read('Akosombo, from Friday', bare)).toEqual(['Akosombo', null, 'from Friday'])
    expect(read('Akosombo weekend for two')).toEqual(['Akosombo', null, 'weekend for two'])
    expect(read('two of us, Akosombo please', true)[0]).toBe('Akosombo')
    // Someone's colleagues aren't where they are going
    expect(read('a party for my Kumasi colleagues').slice(0, 2)).toEqual([null, null])
  })
  it('the ways people say where they start and want to go', () => {
    expect(read('we live in Tema and want Senchi')).toEqual(['Senchi', 'Tema', ''])
    expect(read('visit Akosombo next weekend')).toEqual(['Akosombo', null, 'next weekend'])
    expect(read('Accra to Akosombo for two')).toEqual(['Akosombo', 'Accra', 'for two'])
    expect(read('from Accra to Ho')).toEqual(['Ho', 'Accra', ''])
    expect(read('We\'re in Kumasi, a day out near Senchi')).toEqual(['Senchi', 'Kumasi', 'a day out'])
  })
  it('no town is left in the words an address carries, said however', () => {
    for (const s of ['Weekend at Akosombo or Ho', 'near Akosombo or Senchi', 'a party for my Kumasi colleagues', 'Ho or Wa, you pick', 'Cape Coast and Elmina in March', 'Tema New Town to Senchi, then Ada']) {
      const { rest } = placeSaid(s)
      expect(TOWNS.filter(t => new RegExp(`(?<!\\p{L})${t.name}(?!\\p{L})`, t.name.length > 3 ? 'iu' : 'u').test(rest)).map(t => t.name), `${s} → ${rest}`).toEqual([])
    }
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
