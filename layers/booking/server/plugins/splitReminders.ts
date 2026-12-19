import type { PgBoss } from 'pg-boss'
import { SPLIT_REMINDER_QUEUE, remindSplitPayers } from '../utils/splitReminders'

/**
 * Reminders to split payers who haven't paid (#102, D218): every five
 * minutes, each round once per payer (`remindSplitPayers()`). Through the
 * outbox (D88): on staging only allowlisted numbers and addresses get them.
 * Logs carry booking codes, payer numbers and rounds only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(SPLIT_REMINDER_QUEUE))) await boss.createQueue(SPLIT_REMINDER_QUEUE, { policy: 'singleton' })
      await boss.work(SPLIT_REMINDER_QUEUE, async () => {
        for (const line of await remindSplitPayers()) console.log(`[split-reminders] ${line}`)
      })
      await boss.schedule(SPLIT_REMINDER_QUEUE, '*/5 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[split-reminders] Could not start the reminder job:', err)
    }
  })
})
