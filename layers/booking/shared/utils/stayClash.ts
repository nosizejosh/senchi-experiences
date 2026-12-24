/**
 * Nights with more parties than rooms (#65, D323), the rooms that share a
 * space included (#274): two bookings in F2, or F5 sold whole while F5a has
 * a guest from Airbnb. Pure and unit-tested; the job that keeps and tells
 * them is server/utils/stayClashes.ts.
 */
import type { StayChannel, ClashParty } from './channels'
import { emptySpace, spaceKey, takenOn } from './staySpace'

export interface ClashStay { id: string, organizationId: string, name: string, whole: string | null }
/** One party's rooms in a stay on a night; `capacity` is the stay's rooms that night when it is known */
export interface StayRow { productId: string, date: string, capacity: number | null, rooms: number, via: 'here' | StayChannel, channelName?: string, code?: string }
export interface Clash { organizationId: string, productId: string, onDate: string, parties: ClashParty[] }

/** By the whole stay and night, with everyone in the rooms that are over */
export function findClashes(stays: ClashStay[], rows: StayRow[]): Clash[] {
  const byId = new Map(stays.map(s => [s.id, s]))
  const space = emptySpace()
  for (const s of stays) space.kin.set(s.id, { whole: s.whole, parts: stays.filter(x => x.whole === s.id).map(x => x.id) })
  const capacity = new Map<string, number>()
  for (const r of rows) {
    const k = spaceKey(r.productId, r.date)
    space.taken.set(k, (space.taken.get(k) ?? 0) + r.rooms)
    if (r.capacity != null) capacity.set(k, Math.max(capacity.get(k) ?? 0, r.capacity))
  }
  const out = new Map<string, Clash>()
  for (const k of [...space.taken.keys()].sort()) {
    const [id, date] = k.split(' ') as [string, string]
    const stay = byId.get(id)
    // A night with no room on sale here (closed, or no schedule) still has one room for a channel to sell
    if (!stay || takenOn(space, id, date) <= Math.max(1, capacity.get(k) ?? 1)) continue
    const kin = space.kin.get(id)!
    const inIt = new Set([id, ...(kin.whole ? [kin.whole] : []), ...kin.parts])
    const root = stay.whole ?? id
    const clash = out.get(spaceKey(root, date)) ?? { organizationId: stay.organizationId, productId: root, onDate: date, parties: [] }
    for (const r of rows) {
      if (r.date !== date || !inIt.has(r.productId)) continue
      const party: ClashParty = { productId: r.productId, name: byId.get(r.productId)!.name, via: r.via, ...(r.channelName ? { channelName: r.channelName } : {}), ...(r.code ? { code: r.code } : {}) }
      if (!clash.parties.some(p => p.productId === party.productId && p.via === party.via && p.channelName === party.channelName && p.code === party.code)) clash.parties.push(party)
    }
    out.set(spaceKey(root, date), clash)
  }
  return [...out.values()].sort((a, b) => a.onDate.localeCompare(b.onDate) || a.productId.localeCompare(b.productId))
}
