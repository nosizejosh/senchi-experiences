import type { PgBoss } from 'pg-boss'
import { CHECK_REMINDER_QUEUE, runCheckReminders } from '../utils/checkReminders'

/**
 * Partner checks running out are told by email, each twice (#518, D189): 30
 * days before and on the day. Every minute, like the late alerts (D129), so a
 * refused send is tried again soon and a reminder follows the day it is due
 * within a minute or two. A run with nothing due is one cheap query.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(CHECK_REMINDER_QUEUE))) await boss.createQueue(CHECK_REMINDER_QUEUE, { policy: 'singleton' })
      await boss.work(CHECK_REMINDER_QUEUE, async () => {
        const r = await runCheckReminders()
        if (r.raised || r.told || r.notSent) console.log(`[checks] ${r.raised} due, ${r.told} emailed, ${r.notSent} not sent, across ${r.hosts} hosts`)
      })
      await boss.schedule(CHECK_REMINDER_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[checks] Could not start the check reminders:', err)
    }
  })
})
