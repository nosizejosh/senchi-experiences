import type { PgBoss } from 'pg-boss'
import { deleteOldConversations } from '../utils/conciergeService'
import { deleteOldHelpQuestions } from '../../../manual/server/utils/askHelpService'

export const CONCIERGE_RETENTION_QUEUE = 'concierge.retention'

/**
 * Concierge conversations are kept 30 days from their last message (D239),
 * and Ask Help's questions 30 days from when they were asked (D269): every day at 04:41 Accra time the job deletes older ones. A day the server
 * was down runs once when it is back. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(CONCIERGE_RETENTION_QUEUE))) await boss.createQueue(CONCIERGE_RETENTION_QUEUE, { policy: 'singleton' })
      await boss.work(CONCIERGE_RETENTION_QUEUE, async () => {
        const r = await deleteOldConversations()
        console.log(`[concierge] ${r.deleted} conversations older than ${r.cutoff} deleted`)
        // Ask Help's questions are kept the same 30 days (#666, D269)
        const h = await deleteOldHelpQuestions()
        console.log(`[ask-help] ${h.deleted} questions older than ${h.cutoff} deleted`)
      })
      await boss.schedule(CONCIERGE_RETENTION_QUEUE, '41 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[concierge] Could not start the daily clear-out:', err)
    }
  })
})
