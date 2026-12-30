/** Places in the guest's own words (#1270, D470) */
import { describe, expect, it } from 'vitest'
import { matched, placeSaid, placesFor } from '../../../layers/catalogue/app/lib/placeSaid'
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
