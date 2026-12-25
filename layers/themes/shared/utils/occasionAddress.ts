/**
 * Where an occasion's pages are (#880, D356). An occasion's id is kept in
 * bookings, plans, offer codes and `/api/v1`, so it never changes; its
 * address can. One listed here has an address that isn't its id, and the
 * old address goes on to it for good (`layers/themes/server/middleware/occasion-address.ts`).
 * Every link to an occasion or its planner is made here
 * (tests/unit/themes/occasion-address.test.ts).
 */
export const OCCASION_ADDRESS: Record<string, string> = {
  'stay-by-the-volta': 'stay-at-senchi'
}

/** The address of an occasion, from its id */
export const occasionAddress = (id: string): string => Object.hasOwn(OCCASION_ADDRESS, id) ? OCCASION_ADDRESS[id]! : id
/** The id of the occasion at an address; an id itself still answers */
export const occasionAt = (address: string): string => Object.keys(OCCASION_ADDRESS).find(id => OCCASION_ADDRESS[id] === address) ?? address

export const occasionPath = (id: string): string => `/${occasionAddress(id)}`
export const planPath = (id: string): string => `/plan/${occasionAddress(id)}`

/** Where an old address goes now, with what followed it; null for any other */
export function movedOccasion(url: string): string | null {
  const [path, ...query] = url.split('?')
  const m = path!.match(/^(\/plan)?\/([a-z0-9-]+)(\/ideas)?\/?$/)
  if (!m || !Object.hasOwn(OCCASION_ADDRESS, m[2]!) || (m[3] && !m[1])) return null
  return `${m[1] ?? ''}${occasionPath(m[2]!)}${m[3] ?? ''}${query.length ? `?${query.join('?')}` : ''}`
}
