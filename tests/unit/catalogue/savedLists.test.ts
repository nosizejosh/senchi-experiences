import { describe, expect, it } from 'vitest'
import {
  addTo, cleanListName, createList, deleteList, emptySaved, FIRST_LIST, isSaved, keepShared, listsWith, MAX_LISTS,
  planFrom, readSaved, readShared, removeFrom, renameList, savedCount, shareQuery
} from '../../../layers/catalogue/shared/utils/savedLists'

describe('saved lists (#229, D51)', () => {
  it('makes "My saves" on the first heart, then uses the last list', () => {
    const first = addTo(emptySaved(), 'product', 'dodi-island-cruise')
    let { state } = first
    const { id } = first
    expect(state.lists.map(l => l.name)).toEqual([FIRST_LIST])
    expect(state.last).toBe(id)
    const made = createList(state, 'Mum\'s 60th')
    ;({ state } = addTo(made.state, 'product', 'senchi-f2', made.id))
    expect(state.last).toBe(made.id)
    ;({ state } = addTo(state, 'occasion', 'romantic-weekend'))
    expect(state.lists.find(l => l.id === made.id)!.items.map(i => i.slug)).toEqual(['romantic-weekend', 'senchi-f2'])
    expect(savedCount(state)).toBe(3)
  })

  it('keeps an item once per list but allows it in several lists', () => {
    const first = addTo(emptySaved(), 'product', 'senchi-f2')
    let { state } = first
    const a = first.id
    ;({ state } = addTo(state, 'product', 'senchi-f2', a))
    const b = createList(state, 'Team day')
    ;({ state } = addTo(b.state, 'product', 'senchi-f2', b.id))
    expect(listsWith(state, 'product', 'senchi-f2')).toEqual([a, b.id])
    state = removeFrom(state, 'product', 'senchi-f2', a!)
    expect(listsWith(state, 'product', 'senchi-f2')).toEqual([b.id])
    state = removeFrom(state, 'product', 'senchi-f2')
    expect(isSaved(state, 'product', 'senchi-f2')).toBe(false)
  })

  it('cleans names, refuses duplicates and caps the number of lists', () => {
    expect(cleanListName('  Team   day out  ')).toBe('Team day out')
    expect(cleanListName('x'.repeat(60))).toHaveLength(40)
    expect(cleanListName('   ')).toBe('')
    let s = createList(emptySaved(), 'Team day').state
    const again = createList(s, 'team DAY')
    expect(again.state.lists).toHaveLength(1)
    expect(again.id).toBe(s.lists[0]!.id)
    for (let i = 0; i < MAX_LISTS + 3; i++) s = createList(s, `List ${i}`).state
    expect(s.lists).toHaveLength(MAX_LISTS)
    expect(createList(s, 'One more').id).toBeNull()
  })

  it('renames and deletes lists, moving "last" on', () => {
    let s = createList(emptySaved(), 'A').state
    const b = createList(s, 'B')
    s = addTo(b.state, 'product', 'senchi-f2', b.id).state
    expect(renameList(s, b.id!, 'a').lists[1]!.name).toBe('B') // taken
    expect(renameList(s, b.id!, 'Birthday').lists[1]!.name).toBe('Birthday')
    s = deleteList(s, b.id!)
    expect(s.lists.map(l => l.name)).toEqual(['A'])
    expect(s.last).toBe(s.lists[0]!.id)
  })

  it('reads stored state defensively', () => {
    expect(readSaved(null)).toEqual(emptySaved())
    expect(readSaved({ v: 2, lists: [] })).toEqual(emptySaved())
    const s = readSaved({ v: 1, last: 'zz', lists: [
      { id: 'a', name: ' Trip ', items: [{ kind: 'product', slug: 'senchi-f2', at: 'x' }, { kind: 'product', slug: 'senchi-f2' }, { kind: 'bad', slug: 'x-y' }, { kind: 'product', slug: 'NO' }] },
      { id: 'b', name: '', items: [] }
    ] })
    expect(s.lists).toHaveLength(1)
    expect(s.lists[0]!.name).toBe('Trip')
    expect(s.lists[0]!.items.map(i => i.slug)).toEqual(['senchi-f2'])
    expect(s.last).toBe('a')
  })

  it('shares a list as slugs only and keeps a shared list as your own', () => {
    let s = createList(emptySaved(), 'Team day')
    let state = addTo(s.state, 'product', 'dodi-island-cruise', s.id).state
    state = addTo(state, 'occasion', 'team-day-out', s.id).state
    const q = shareQuery(state.lists[0]!)
    expect(q).toEqual({ name: 'Team day', items: 'o:team-day-out,p:dodi-island-cruise' })
    const shared = readShared(q)!
    expect(shared.items).toEqual([{ kind: 'occasion', slug: 'team-day-out' }, { kind: 'product', slug: 'dodi-island-cruise' }])
    expect(readShared({ items: 'x:bad,p:OK,p:a-b,p:a-b' })).toEqual({ name: 'Shared list', items: [{ kind: 'product', slug: 'a-b' }] })
    expect(readShared({ name: 'x' })).toBeNull()
    s = { state: emptySaved(), id: null }
    const kept = keepShared(s.state, shared)
    expect(kept.state.lists[0]!.name).toBe('Team day')
    expect(kept.state.lists[0]!.items.map(i => i.slug)).toEqual(['team-day-out', 'dodi-island-cruise'])
  })

  it('plans a trip from a list: the stay with things to do, a day out, or the occasion', () => {
    const kinds: Record<string, string> = { 'senchi-f2': 'stay_night', 'dodi-island-cruise': 'experience', 'afrikiko-riverside-lunch': 'meal' }
    const kindOf = (slug: string) => kinds[slug]
    const list = (slugs: Array<[('product' | 'occasion'), string]>) => ({ id: 'a', name: 'A', at: '', items: slugs.map(([kind, slug]) => ({ kind, slug, at: '' })) })
    expect(planFrom(list([['product', 'dodi-island-cruise'], ['product', 'senchi-f2'], ['product', 'gone-now']]), kindOf))
      .toEqual({ path: '/plan/stay-by-the-volta', query: { stay: 'senchi-f2', with: 'dodi-island-cruise' } })
    expect(planFrom(list([['product', 'dodi-island-cruise'], ['product', 'afrikiko-riverside-lunch']]), kindOf))
      .toEqual({ path: '/plan/lake-day-out', query: { with: 'dodi-island-cruise,afrikiko-riverside-lunch' } })
    expect(planFrom(list([['occasion', 'romantic-weekend']]), kindOf)).toEqual({ path: '/romantic-weekend' })
    expect(planFrom(list([]), kindOf)).toBeNull()
  })
})
