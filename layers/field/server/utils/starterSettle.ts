import { and, eq, inArray, isNull } from 'drizzle-orm'
import { starterPlace } from '~~/server/database/schema'
import type { FieldTx } from './prospects'

/**
 * What settles a starter place (#1306, D480): what the open data said is taken
 * out in the same transaction that makes ours, so there are never two, and
 * never neither. Its id stays, or the next import would bring it back.
 */
export type StarterOutcome = 'place' | 'prospect' | 'not_there' | 'have_it' | 'double' | 'dropped'
const EMPTY = { use: null, what: null, name: null, lat: null, lng: null, town: null, region: null } as const
const AT_ONCE = 1000

export async function settleStarter(tx: Pick<FieldTx, 'update'>, ids: string[], outcome: StarterOutcome): Promise<number> {
  let n = 0
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    n += (await tx.update(starterPlace).set({ ...EMPTY, outcome, settledAt: new Date() }).where(and(inArray(starterPlace.id, ids.slice(i, i + AT_ONCE)), isNull(starterPlace.outcome))).returning({ id: starterPlace.id })).length
  }
  return n
}

/** Ours is what a scout saw: a pin that is the open data's own, to the last figure, was copied and not taken there */
export async function notCopied(tx: Pick<FieldTx, 'select'>, id: string, pin: { lat: number, lng: number }) {
  const [s] = await tx.select({ lat: starterPlace.lat, lng: starterPlace.lng }).from(starterPlace).where(eq(starterPlace.id, id)).limit(1)
  if (s?.lat === pin.lat && s?.lng === pin.lng) throw createError({ statusCode: 422, statusMessage: 'Take the pin yourself, standing there.', data: { reason: 'check' } })
}
