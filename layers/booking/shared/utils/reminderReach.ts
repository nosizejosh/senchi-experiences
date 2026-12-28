/**
 * What the organisers read beside someone who hasn't paid (#102, D218): when
 * a reminder last went to them, and whether none can reach them.
 *
 * A reminder the provider refused is not yet a dead end: the site tries its
 * own rounds again for six hours (D218), and an organiser whose Remind was
 * refused has been told to try again (D399). Once that time is over nothing
 * more will go by itself, so a payer whose every reminder ended that way, or
 * had no way to them at all, is one I can't reach (#1004, D421). Before, a
 * refusal counted as reached for good, and the row said nothing.
 */

/** How long a refused round is tried again, and so how long a refusal may still turn into a reminder that went (technical: the retries' length, D218) */
export const REFUSED_TRY_HOURS = 6

export interface ReminderRow {
  payerId: string
  round: string
  /** `sending`, `sent`, `held`, `failed`, `not_configured` or `no_address` */
  status: string
  /** When the round was first tried: a retry keeps it */
  createdAt: Date
}

/** A refused reminder first tried at `createdAt` may still go */
export const refusedMayStillGo = (createdAt: Date, now: Date) => now.getTime() - createdAt.getTime() < REFUSED_TRY_HOURS * 3_600_000

/**
 * `at`: each payer's last reminder that went, was held by the outbox or is
 * being sent. `unreachable`: payers with reminders, none of which went or
 * still may.
 */
export function reminderReach(rows: ReminderRow[], now: Date): { at: Map<string, Date>, unreachable: Set<string> } {
  const at = new Map<string, Date>()
  const open = new Set<string>()
  for (const r of rows) {
    const deadEnd = ['not_configured', 'no_address'].includes(r.status) || (r.status === 'failed' && !refusedMayStillGo(r.createdAt, now))
    if (!deadEnd) open.add(r.payerId)
    if (['sent', 'held', 'sending'].includes(r.status) && (!at.get(r.payerId) || r.createdAt > at.get(r.payerId)!)) at.set(r.payerId, r.createdAt)
  }
  return { at, unreachable: new Set(rows.map(r => r.payerId).filter(id => !open.has(id))) }
}
