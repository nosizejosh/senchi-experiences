import type { PgBoss } from 'pg-boss'
import { moveAllShown } from '../utils/ratings'
import { REVIEW_REPLY_QUEUE } from '../utils/reviewReplyNudge'
import { lookAtReviews } from '../utils/reviewReplyWork'

/**
 * Replies to what guests wrote (#1098, D492): asked for as a rating is saved
 * (`afterRating()`), and each hour at 37 minutes past for one that couldn't be
 * and for a yes that ran out. One at a time. Switched off, as it starts, it
 * does nothing. The same run moves the ratings guests see where enough have
 * come and a stop left them behind (#1202). Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(REVIEW_REPLY_QUEUE))) await boss.createQueue(REVIEW_REPLY_QUEUE, { policy: 'singleton', expireInSeconds: 600 })
      await boss.work(REVIEW_REPLY_QUEUE, async () => {
        const moved = await moveAllShown().catch(err => console.error('[ratings] Could not look for ratings left behind (#1202):', String((err as Error)?.message ?? err).slice(0, 160)))
        if (moved) console.log(`[ratings] ${moved} products' ratings moved, left behind before`)
        const r = await lookAtReviews()
        if (r.drafted || r.asked) console.log(`[review-replies] ${r.drafted} drafted, ${r.asked} asked for again`)
      })
      await boss.schedule(REVIEW_REPLY_QUEUE, '37 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[review-replies] Could not start its job:', err)
    }
  })
})
