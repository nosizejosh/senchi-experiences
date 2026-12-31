import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sameAnswer } from '../../../layers/field/shared/utils/packs'
import { changedAnswers, clashRows, DO, holds, inOrder, isLater, overClash, stuckTitle, withoutClash, withWaiting, type Delivered, type Doing, type QueueKind, type Queued, type Stuck } from '../../../layers/field/shared/utils/phoneQueue'
import type { ProspectView } from '../../../layers/field/shared/utils/scouts'

/** What waits on a scout's phone (#1103, D443) */
const root = join(__dirname, '../../..')
const there: ProspectView = { id: 'p1', name: 'Kente', category: 'craft', lat: 6.2, lng: 0.1, contactName: null, contactPhone: null, note: null, areaId: 'a', area: 'Senchi', status: 'found', version: 1, foundAt: '2026-12-20T09:00:00Z', updatedAt: '2026-12-20T09:00:00Z', visits: [], pack: null, photos: [] }
let seq = 0
const done = (prospect: string, d: Doing): Queued => ({ ...d, seq: ++seq, slug: '82brands', user: 'u', at: '2026-12-28T10:00:00Z', prospect, name: 'Kente' })
const KINDS: QueueKind[] = ['add', 'change', 'visit', 'pack', 'photo', 'photo-off', 'send', 'back']

describe('the list with what waits in it', () => {
  it('shows a day\'s work at once, in order', () => {
    const photo = { id: 'f1', kind: 'photo' as const, takenBy: null }
    const [p] = withWaiting([there], [
      done('p1', DO.visit('p1', { id: 'v1', outcome: 'agreed', note: null, visitedAt: '2026-12-28T10:00:00Z' })),
      done('p1', DO.change('p1', { name: 'Kente House' }, { name: 'Kente' })),
      done('p1', DO.pack('p1', { places: 4 }, { places: null })), done('p1', DO.pack('p1', { places: 6 }, { places: 4 })),
      done('p1', DO.photo('p1', photo)), done('p1', DO.photo('p1', { ...photo, id: 'f2' })), done('p1', DO.photoOff('p1', photo)), done('p1', DO.send('p1', null))
    ])
    expect(p).toMatchObject({ name: 'Kente House', status: 'agreed', waiting: true, visits: [{ id: 'v1' }], photos: [{ id: 'f2' }], pack: { places: 6, status: 'submitted' } })
  })
  it('puts a new one first, and never twice once the server has it', () => {
    const add = done('p2', DO.add({ id: 'p2', name: 'Boat', category: 'water', lat: 6, lng: 0, foundAt: '2026-12-28T10:00:00Z' }))
    expect(withWaiting([there], [add]).map(p => p.id)).toEqual(['p2', 'p1'])
    expect(withWaiting([there, { ...there, id: 'p2', name: 'Boat', version: 1 }], [add])).toHaveLength(2)
    const v = done('p1', DO.visit('p1', { id: 'v1', outcome: 'met', note: null, visitedAt: '2026-12-28T10:00:00Z' }))
    const sent = { ...there, status: 'talking' as const, visits: [{ id: 'v1', outcome: 'met' as const, note: null, visitedAt: '2026-12-28T10:00:00Z' }] }
    expect(withWaiting([sent], [v])[0]!.visits).toHaveLength(1)
  })
  it('doesn\'t change what it was given', () => {
    withWaiting([there], [done('p1', DO.change('p1', { name: 'X' }, { name: 'Kente' }))])
    expect(there.name).toBe('Kente')
  })
})

/** The worker's own copy of the rules, taken out of the file the browser runs */
const sw = readFileSync(join(root, 'public/scout/sw.js'), 'utf8')
const worker = new Function(`${/^const holds = [\s\S]*?^}$/m.exec(sw)![0]}\nreturn { holds, isLater, inOrder }`)() as { holds: typeof holds, isLater: typeof isLater, inOrder: typeof inOrder }

describe.each([['the page', inOrder], ['its worker, with the app closed', worker.inOrder]])('sending, by %s', (_who, send) => {
  /** What went, with what the server says to each kind; everything else is taken */
  const went = async (kinds: Array<QueueKind | [QueueKind, string]>, says: Partial<Record<QueueKind, Delivered>> = {}, refused: QueueKind[] = []) => {
    const entry = (k: QueueKind | [QueueKind, string]) => (Array.isArray(k) ? { kind: k[0], prospect: k[1] } : { kind: k, prospect: 'p1' }) as Queued
    const out: string[] = []
    await send(kinds.map(entry), refused.map(entry), async (e) => { out.push(e.prospect === 'p1' ? e.kind : `${e.kind} ${e.prospect}`); return says[e.kind] ?? 'done' })
    return out
  }
  it('everything goes in the order it was done', async () => {
    expect(await went(['add', 'photo', 'visit', 'pack', 'send', 'back', 'pack'])).toEqual(['add', 'photo', 'visit', 'pack', 'send', 'back', 'pack'])
  })
  it('one not added holds up all that was done to it, and nothing of another\'s', async () => {
    expect(await went(['add', 'visit', 'photo', ['visit', 'p2']], { add: 'refused' })).toEqual(['add', 'visit p2'])
  })
  it('a pack sent and taken back while a part of it is held up doesn\'t end up sent', async () => {
    expect(await went(['pack', 'send', 'back', 'pack', 'visit'], { pack: 'refused' })).toEqual(['pack', 'visit'])
    expect(await went(['photo', 'send', 'back'], { photo: 'held' })).toEqual(['photo'])
    expect(await went(['send', 'back'], {}, ['pack'])).toEqual([])
  })
  it('a pack refused as incomplete lets what is missing through', async () => {
    expect(await went(['pack', 'photo'], {}, ['send'])).toEqual(['pack', 'photo'])
    expect(await went(['send', 'pack'], { send: 'refused' })).toEqual(['send', 'pack'])
  })
  it('a photo too big for the signal waits, and the rest go', async () => {
    expect(await went(['photo', 'visit', ['photo', 'p2'], ['add', 'p3']], { photo: 'held' })).toEqual(['photo', 'visit', 'photo p2', 'add p3'])
  })
  it('with us down it stops after three, and at once when signed out', async () => {
    expect(await went([['visit', 'a'], ['visit', 'b'], ['visit', 'c'], ['visit', 'd']], { visit: 'held' })).toHaveLength(3)
    expect(await went(['visit', 'change'], { visit: 'stop' })).toEqual(['visit'])
  })
})

describe('what waits for what', () => {
  it('nothing goes before the prospect itself, nor a pack before its parts', () => {
    for (const k of KINDS) {
      expect(holds('add', k), k).toBe(true)
      expect(holds(k, 'send'), k).toBe(true)
    }
    expect(holds('pack', 'visit')).toBe(false)
    expect(holds('pack', 'pack')).toBe(true)
    // Six photos already: another can still be taken off, and a licence still goes
    expect(holds('photo', 'photo-off') || holds('photo', 'photo')).toBe(false)
  })
  it('signed out, too many, or us being down is "later", never "no"', () => {
    expect([401, 403, 408, 429, 500, 503].every(isLater)).toBe(true)
    expect([400, 404, 409, 413, 415, 422].some(isLater)).toBe(false)
  })
  it('its worker keeps the same names, version and answers', () => {
    for (const a of KINDS) for (const b of KINDS) expect(worker.holds(a, b), `${a} ${b}`).toBe(holds(a, b))
    for (let s = 400; s < 600; s++) expect(worker.isLater(s), String(s)).toBe(isLater(s))
    const store = readFileSync(join(root, 'layers/field/app/utils/scoutStore.ts'), 'utf8')
    const phone = readFileSync(join(root, 'layers/field/app/composables/useScoutPhone.ts'), 'utf8')
    expect(/indexedDB\.open\('([^']+)', (\d+)\)/.exec(sw)!.slice(1)).toEqual([/SCOUT_DB = '([^']+)'/.exec(store)![1], /open\(SCOUT_DB, (\d+)\)/.exec(store)![1]])
    expect(sw).toContain(`const TAG = '${/SEND_TAG = '([^']+)'/.exec(phone)![1]}'`)
  })
  it('and signing out clears all of it', () => {
    const clear = readFileSync(join(root, 'layers/shared/app/utils/hostPhone.ts'), 'utf8')
    // The names are built from the app's; what they must come to is what the worker and the store use
    expect(clear).toContain('`senchi-${app}-`')
    expect([sw.includes("const KEPT = 'senchi-scout-v"), sw.includes("const NEXT = 'senchi-scout-next-v"), sw.includes("open('senchi-scout'")]).toEqual([true, true, true])
  })
})

describe('what the scout is told', () => {
  const stuck = (entry: Queued, now: Stuck['now']): Stuck => ({ seq: entry.seq, slug: '82brands', user: 'u', entry, said: '', reason: 'changed', now, theirs: null })
  it('both answers of a clash, in words', () => {
    const e = done('p1', DO.pack('p1', { places: 10, rates: [{ label: 'Adult', pesewas: 5000, basis: 'per_person' }] }, { places: 8, rates: [] }))
    expect(clashRows(stuck(e, { places: 6, rates: [] }))).toEqual([{ label: 'Places', mine: '10', now: '6' }, { label: 'What they charge', mine: 'Adult: GH₵50 a person', now: 'Nothing' }])
    expect(clashRows(stuck(done('p1', DO.change('p1', { lat: 1, lng: 2 }, { lat: 0, lng: 0 })), { lat: 3, lng: 4 }))).toHaveLength(1)
  })
  it('Use mine and Keep what\'s there settle the answers that clashed, and lose none beside them', () => {
    const s = stuck(done('p1', DO.pack('p1', { places: 10, days: [1] }, { places: 8, days: [] })), { places: 6 })
    expect(overClash(s)).toMatchObject({ seq: s.seq, send: { body: { change: { places: 10, days: [1] }, was: { places: 6, days: [] } } } })
    expect(withoutClash(s)).toMatchObject({ seq: s.seq, send: { body: { change: { days: [1] }, was: { days: [] } } } })
    expect((withoutClash(s) as { send: { body: { change: object } } }).send.body.change).not.toHaveProperty('places')
    expect(withoutClash(stuck(done('p1', DO.pack('p1', { places: 10 }, { places: 8 })), { places: 6 }))).toBeNull()
    // Half a pin is no pin
    const pin = withoutClash(stuck(done('p1', DO.change('p1', { lat: 1, lng: 2, note: 'x' }, { lat: 0, lng: 0, note: null })), { lat: 3 })) as { send: { body: { change: object } } }
    expect(pin.send.body.change).toEqual({ note: 'x' })
  })
  it('names what it was', () => {
    for (const d of [DO.send('p1', null), DO.back('p1'), DO.visit('p1', { id: 'v', outcome: 'met', note: null, visitedAt: '' })]) expect(stuckTitle(done('p1', d))).toMatch(/Kente/)
  })
  it('a form sends only what it changed, with what it saw', () => {
    expect(changedAnswers({ a: 1, b: [1] }, { a: 2, b: [1] }, sameAnswer)).toEqual({ change: { a: 2 }, was: { a: 1 } })
    expect(changedAnswers({ a: 1 }, { a: 1 }, sameAnswer)).toBeNull()
  })
})
