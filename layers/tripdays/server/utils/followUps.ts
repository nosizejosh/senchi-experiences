import { sql } from 'drizzle-orm'
import { fromDrizzle } from 'pg-boss'
import { usePgBoss } from '~~/server/plugins/pgboss'

/**
 * What trip days do next (#1112): the next call, the next time a partner is
 * asked, a driver's details on their way to the guest. Each is a job asked for
 * when it is known, for the moment it is due, so nothing is looked for every
 * minute (D465). What *starts* a chase or a call is a playbook (D449), never
 * this. A job that finds its reason gone does nothing.
 */
export const FOLLOW_UPS_QUEUE = 'tripdays.next'
export type FollowUp =
  | { do: 'call', call: string, step: number }
  /** `run`: the playbook's run it belongs to; undone or over, nothing more goes */
  | { do: 'chase', line: string, n: number, run: string }
  /** `waits`: its car can't go, its owner knows, and this is a look whether that is put right */
  | { do: 'tell-driver', line: string, version: number, waits?: boolean }
  /** A smaller car (#1123): the guest is told there is a question, then the money back is asked for once they say yes */
  | { do: 'ask-guest-car', car: string }
  | { do: 'car-money-back', car: string }

/** `tx`: kept or lost with the change that asks for it */
export async function next(job: FollowUp, afterSeconds = 0, tx?: Parameters<typeof fromDrizzle>[0]) {
  await (await usePgBoss()).send(FOLLOW_UPS_QUEUE, job, { ...(tx ? { db: fromDrizzle(tx, sql) } : {}), startAfter: afterSeconds, retryLimit: 6, retryDelay: 60, retryBackoff: true })
}
