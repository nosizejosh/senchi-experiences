import type { PgBoss } from 'pg-boss'
import { PUSH_REMINDER_QUEUE, runPushReminders } from '../utils/pushReminders'

/** Push reminders to phones that asked for them (#246, D149): each hour, at seven past, in daylight */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PUSH_REMINDER_QUEUE))) await boss.createQueue(PUSH_REMINDER_QUEUE, { policy: 'singleton' })
      await boss.work(PUSH_REMINDER_QUEUE, async () => {
        const r = await runPushReminders()
        if ('due' in r && r.due) console.log(`[push] ${r.due} reminders due: ${r.sent} sent, ${r.held} held, ${r.notSent} not sent`)
      })
      await boss.schedule(PUSH_REMINDER_QUEUE, '7 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[push] Could not start the push reminders:', err)
    }
  })
})
