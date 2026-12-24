import type { PgBoss } from 'pg-boss'
import { COMPANY_REMINDER_QUEUE, remindCompanies } from '../utils/companyReminders'

/**
 * Reminders to companies whose booking on credit falls due (#633, D292):
 * every minute from System → Reminders' hour, each once (`remindCompanies()`),
 * through the outbox (D88). Logs carry booking codes and results only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(COMPANY_REMINDER_QUEUE))) await boss.createQueue(COMPANY_REMINDER_QUEUE, { policy: 'singleton' })
      await boss.work(COMPANY_REMINDER_QUEUE, async () => {
        for (const line of await remindCompanies()) console.log(`[company-reminders] ${line}`)
      })
      await boss.schedule(COMPANY_REMINDER_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[company-reminders] Could not start the reminder job:', err)
    }
  })
})
