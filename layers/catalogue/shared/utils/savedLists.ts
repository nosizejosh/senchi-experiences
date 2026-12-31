/**
 * Saved lists, the guest's wishlists (#229, D51). Pure functions over the
 * state kept on the phone (useSaved), so every rule is tested once here:
 * - Named lists. The first heart makes "My saves"; later hearts go to the
 *   list the guest used last. An item can sit in several lists.
 * - Slugs and dates only: names, photos and prices always come fresh from
 *   the server, so nothing here goes stale or carries guest details.
 * - Caps: 20 lists, 100 items a list, names 40 characters.
 * - A shared link carries a list's name and slugs (`/saved?name=…&items=…`).
 */
import { occasionPath, planPath } from '../../../themes/shared/utils/occasionAddress'

export type SavedKind = 'product' | 'occasion'
export interface SavedItem { kind: SavedKind, slug: string, at: string }
export interface SavedList { id: string, name: string, items: SavedItem[], at: string }
export interface SavedState { v: 1, lists: SavedList[], last: string | null }

export const MAX_LISTS = 20
export const MAX_ITEMS = 100
export const MAX_NAME = 40
export const FIRST_LIST = 'My saves'
const SLUG = /^[a-z0-9-]{2,80}$/

export const emptySaved = (): SavedState => ({ v: 1, lists: [], last: null })

const now = () => new Date().toISOString()
const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

/** A list name as typed: trimmed, spaces squeezed, at most 40 characters; '' if nothing usable */
export function cleanListName(name: unknown): string {
  return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : ''
}

/** Whatever was stored, made safe: unknown shapes become an empty state, bad items are dropped */
export function readSaved(raw: unknown): SavedState {
  const s = raw as Partial<SavedState> | null
  if (!s || s.v !== 1 || !Array.isArray(s.lists)) return emptySaved()
  const lists = s.lists.slice(0, MAX_LISTS).flatMap((l) => {
    const name = cleanListName(l?.name)
    if (!name || typeof l.id !== 'string') return []
    const seen = new Set<string>()
    const items = (Array.isArray(l.items) ? l.items : []).filter((i): i is SavedItem =>
      !!i && (i.kind === 'product' || i.kind === 'occasion') && SLUG.test(i.slug) && !seen.has(`${i.kind}:${i.slug}`) && !!seen.add(`${i.kind}:${i.slug}`)
    ).slice(0, MAX_ITEMS).map(i => ({ kind: i.kind, slug: i.slug, at: typeof i.at === 'string' ? i.at : now() }))
    return [{ id: l.id, name, items, at: typeof l.at === 'string' ? l.at : now() }]
  })
  const last = lists.some(l => l.id === s.last) ? s.last! : lists[0]?.id ?? null
  return { v: 1, lists, last }
}

export const isSaved = (s: SavedState, kind: SavedKind, slug: string) =>
  s.lists.some(l => l.items.some(i => i.kind === kind && i.slug === slug))

export const listsWith = (s: SavedState, kind: SavedKind, slug: string) =>
  s.lists.filter(l => l.items.some(i => i.kind === kind && i.slug === slug)).map(l => l.id)

export const savedCount = (s: SavedState) =>
  new Set(s.lists.flatMap(l => l.items.map(i => `${i.kind}:${i.slug}`))).size

/** A new list; the same name twice (any case) returns the existing one. null when full or unnamed */
export function createList(s: SavedState, name: string): { state: SavedState, id: string | null } {
  const clean = cleanListName(name)
  if (!clean) return { state: s, id: null }
  const same = s.lists.find(l => l.name.toLowerCase() === clean.toLowerCase())
  if (same) return { state: s, id: same.id }
  if (s.lists.length >= MAX_LISTS) return { state: s, id: null }
  const list: SavedList = { id: newId(), name: clean, items: [], at: now() }
  return { state: { ...s, lists: [...s.lists, list] }, id: list.id }
}

/** Put an item in a list (the last-used one, or a new "My saves"). Returns the list it went into */
export function addTo(s: SavedState, kind: SavedKind, slug: string, listId?: string | null): { state: SavedState, id: string | null } {
  if (!SLUG.test(slug)) return { state: s, id: null }
  let state = s
  let id = listId ?? s.last
  if (!id || !state.lists.some(l => l.id === id)) {
    const made = createList(state, FIRST_LIST)
    state = made.state
    id = made.id
  }
  if (!id) return { state: s, id: null }
  const lists = state.lists.map((l) => {
    if (l.id !== id || l.items.some(i => i.kind === kind && i.slug === slug) || l.items.length >= MAX_ITEMS) return l
    return { ...l, items: [{ kind, slug, at: now() }, ...l.items] }
  })
  const went = lists.find(l => l.id === id)!.items.some(i => i.kind === kind && i.slug === slug)
  return { state: { ...state, lists, last: id }, id: went ? id : null }
}

/** Take an item out of one list, or of every list when listId is left out */
export function removeFrom(s: SavedState, kind: SavedKind, slug: string, listId?: string): SavedState {
  return { ...s, lists: s.lists.map(l => (listId && l.id !== listId) ? l : { ...l, items: l.items.filter(i => !(i.kind === kind && i.slug === slug)) }) }
}

export function renameList(s: SavedState, id: string, name: string): SavedState {
  const clean = cleanListName(name)
  if (!clean || s.lists.some(l => l.id !== id && l.name.toLowerCase() === clean.toLowerCase())) return s
  return { ...s, lists: s.lists.map(l => l.id === id ? { ...l, name: clean } : l) }
}

export function deleteList(s: SavedState, id: string): SavedState {
  const lists = s.lists.filter(l => l.id !== id)
  return { ...s, lists, last: s.last === id ? lists[0]?.id ?? null : s.last }
}

/** A list as a shareable address: its name and `p:slug` / `o:slug` items, nothing else */
export function shareQuery(list: SavedList): { name: string, items: string } {
  return { name: list.name, items: list.items.map(i => `${i.kind === 'product' ? 'p' : 'o'}:${i.slug}`).join(',') }
}

/** A shared address read back: a name and up to 100 valid items, or null */
export function readShared(query: Record<string, unknown>): { name: string, items: Array<{ kind: SavedKind, slug: string }> } | null {
  const name = cleanListName(query.name) || 'Shared list'
  if (typeof query.items !== 'string') return null
  const seen = new Set<string>()
  const items = query.items.split(',').flatMap((x) => {
    const [k, slug] = x.split(':')
    const kind: SavedKind | null = k === 'p' ? 'product' : k === 'o' ? 'occasion' : null
    if (!kind || !slug || !SLUG.test(slug) || seen.has(x)) return []
    seen.add(x)
    return [{ kind, slug }]
  }).slice(0, MAX_ITEMS)
  return items.length ? { name, items } : null
}

/** Keep a shared list as one of your own (merged into a list of the same name if you have one) */
export function keepShared(s: SavedState, shared: { name: string, items: Array<{ kind: SavedKind, slug: string }> }): { state: SavedState, id: string | null } {
  const made = createList(s, shared.name)
  if (!made.id) return made
  let state = made.state
  for (const i of [...shared.items].reverse()) state = addTo(state, i.kind, i.slug, made.id).state
  return { state, id: made.id }
}

/**
 * Plan a trip from a list (D49's address): the first saved stay with the
 * things to do around it, or a day out with the things to do. Occasions only:
 * that occasion's page. Stays are told apart by the catalogue's kind.
 */
export function planFrom(list: SavedList, kindOf: (slug: string) => string | undefined): { path: string, query?: Record<string, string> } | null {
  const products = list.items.filter(i => i.kind === 'product' && kindOf(i.slug)).map(i => i.slug)
  const stay = products.find(p => kindOf(p) === 'stay_night')
  const things = products.filter(p => kindOf(p) !== 'stay_night').slice(0, 10)
  if (stay) return { path: planPath('stay-by-the-volta'), query: { stay, ...(things.length ? { with: things.join(',') } : {}) } }
  if (things.length) return { path: '/plan/lake-day-out', query: { with: things.join(',') } }
  const occasion = list.items.find(i => i.kind === 'occasion')
  return occasion ? { path: occasionPath(occasion.slug) } : null
}
