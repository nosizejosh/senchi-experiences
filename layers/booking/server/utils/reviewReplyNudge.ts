import { usePgBoss } from '~~/server/plugins/pgboss'

/**
 * What a guest's rating sets going, the moment it is saved (and a no, or an
 * answer sent, that changes who still waits) (#1098, D492): the
 * reply's draft, and for a low one the look that opens its corrective action
 * (R19, D478), which otherwise waits for its hour. Asked for through the
 * queue, so a guest never waits for either, and one that can't be asked for
 * is found by the job's own turn. The queues' names are held to the jobs' own
 * by tests/unit/booking/review-reply.test.ts.
 */
export const REVIEW_REPLY_QUEUE = 'bookings.review-replies'
export const LOW_RATING_QUEUE = 'rules.corrective-actions'

export async function afterRating(o: { words: boolean, low: boolean }): Promise<void> {
  try {
    const boss = await usePgBoss()
    if (o.words) await boss.send(REVIEW_REPLY_QUEUE, {})
    if (o.low) await boss.send(LOW_RATING_QUEUE, {})
  }
  catch { /* No worker here: the rating is kept, and each job looks again by itself within the hour */ }
}
