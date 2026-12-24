import type { PgBoss } from 'pg-boss'
import { deleteOldConversations } from '../utils/conciergeService'
import { deleteOldHelpQuestions } from '../../../manual/server/utils/askHelpService'

export const CONCIERGE_RETENTION_QUEUE = 'concierge.retention'

/**
 * Concierge conversations are kept System → Guests and data's days from their last message (30 by
 * default, D239, #664),
 * and Ask Help's questions 30 days from when they were asked (D269): every day at 04:41 Accra time the job deletes older ones. A day the server
 * was down runs once when it is back. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(CONCIERGE_RETENTION_QUEUE))) await boss.createQueue(CONCIERGE_RETENTION_QUEUE, { policy: 'singleton' })
      await boss.work(CONCIERGE_RETENTION_QUEUE, async () => {
        // Each clear-out on its own, so one failing never keeps the other's rows
        const [r, h] = await Promise.allSettled([deleteOldConversations(), deleteOldHelpQuestions()])
        if (r.status === 'fulfilled') console.log(`[concierge] ${r.value.deleted} conversations older than ${r.value.cutoff} deleted`)
        else console.error(`[concierge] clear-out failed: ${String((r.reason as Error)?.message ?? r.reason).slice(0, 160)}`)
        // Ask Help's questions are kept 30 days, fixed (#666, D269)
        if (h.status === 'fulfilled') console.log(`[ask-help] ${h.value.deleted} questions older than ${h.value.cutoff} deleted`)
        else console.error(`[ask-help] clear-out failed: ${String((h.reason as Error)?.message ?? h.reason).slice(0, 160)}`)
        if (r.status === 'rejected' || h.status === 'rejected') throw new Error('a clear-out failed; the job runs again')
      })
      await boss.schedule(CONCIERGE_RETENTION_QUEUE, '41 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[concierge] Could not start the daily clear-out:', err)
    }
  })
})
