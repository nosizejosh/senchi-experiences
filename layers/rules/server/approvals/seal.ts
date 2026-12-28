/**
 * What an approval is held to (#1090, D451), pure so it is unit-tested: the
 * seal over what was shown, and who may say yes.
 */
import { createHash } from 'node:crypto'
import type { Door } from '../playbooks/registry'

/** The same words whatever order the keys come in: Postgres gives jsonb's back in its own */
export const inOrder = (v: unknown): string => JSON.stringify(v ?? null, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a < b ? -1 : 1)) : x)

export interface Shown { kind: string, input: unknown, title: string, will: string, /** What it stands on: what is left on a payment, which stops are booked at once */ now: unknown }
/**
 * One hash over everything the approver read and what it stands on. The page
 * sends back the seal it showed; the server works a new one out before
 * anything is done, and any difference is refused and shown again.
 */
export const sealOf = (s: Shown): string => createHash('sha256').update(inOrder([s.kind, s.input, s.title, s.will, s.now])).digest('hex')

/** Why this person can't approve it, or null. Two-step sign-in is the route's, read from the database */
export function cannotApprove(a: { door: Door | null, requestedBy: string | null, editedBy: string | null }, userId: string): string | null {
  if (a.door !== 'money') return null
  if (a.requestedBy === userId) return 'You asked for this money, so somebody else has to approve it.'
  return null
}
