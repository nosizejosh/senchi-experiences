/**
 * What's taken on each night of a stay, with the rooms that share its space
 * (#274, D63, D321). Pure and unit-tested (tests/unit/booking/stay-space.test.ts);
 * `readStaySpace()` (server/utils/staySpace.ts) reads it from the database.
 *
 * F5 is sold whole, or as its parts F5a and F5b. On any night:
 * - selling the whole takes each part;
 * - selling a part takes the whole;
 * - parts never take each other.
 * With more than one of each (three suites that each split in two), a whole
 * needs one of every part free, so what the parts take from the whole is the
 * most any one of them has sold.
 *
 * Only what is sold or held crosses over. Closing a part (or having no
 * schedule for it) only stops the part being sold alone, so a host can keep
 * the suite whole on ordinary nights; closing the whole leaves the parts.
 */
export interface StaySpace {
  /** Every stay read, by product id: the whole it is part of, and its parts */
  kin: Map<string, { whole: string | null, parts: string[] }>
  /** Rooms booked or held on a night, by `spaceKey()`; its own only */
  taken: Map<string, number>
  /** Closed by hand on a channel it is also sold on (#65), by `spaceKey()`: like closing it here, that stops this stay alone and never its kin */
  closed?: Map<string, number>
}

export const spaceKey = (productId: string, date: string) => `${productId} ${date}`
export const emptySpace = (): StaySpace => ({ kin: new Map(), taken: new Map() })

/** Rooms of a stay that can't be sold on a night: its own sold or held, and what sharing its space takes */
export function takenOn(space: StaySpace, productId: string, date: string): number {
  const own = (id: string) => space.taken.get(spaceKey(id, date)) ?? 0
  const kin = space.kin.get(productId)
  const mine = own(productId) + (space.closed?.get(spaceKey(productId, date)) ?? 0)
  if (!kin) return mine
  return mine + (kin.whole ? own(kin.whole) : 0) + Math.max(0, ...kin.parts.map(own))
}

/** The same, for every night of a stop, as the quote engine reads it: nights with nothing taken are left out */
export function takenByNight(space: StaySpace, productId: string, dates: string[]): Record<string, number> {
  return Object.fromEntries(dates.map(d => [d, takenOn(space, productId, d)] as const).filter(([, n]) => n > 0))
}

/** Counts rooms as taken, on a copy: a second stay in one booking sees what the first took */
export function takeNights(space: StaySpace, productId: string, dates: string[], rooms: number): StaySpace {
  const taken = new Map(space.taken)
  for (const d of dates) taken.set(spaceKey(productId, d), (taken.get(spaceKey(productId, d)) ?? 0) + rooms)
  return { ...space, taken }
}
