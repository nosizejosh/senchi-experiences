import type { PgBoss } from 'pg-boss'
import { lookAfterLog } from '../utils/activityLog'
import { tellActivityAlerts } from '../utils/activityAlerts'

export const ACTIVITY_LOG_QUEUE = 'activity.log'

/**
 * The event log looked after once a night, 02:40 in Accra (#1035, D425): the
 * day that is over counted, the days checked, what is past its time taken
 * out, and the team told of anything wrong. A night the server was down for
 * is made up when it is back. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(ACTIVITY_LOG_QUEUE))) await boss.createQueue(ACTIVITY_LOG_QUEUE, { policy: 'singleton', retryLimit: 3, retryDelay: 600, expireInSeconds: 3600 })
      await boss.work(ACTIVITY_LOG_QUEUE, async () => {
        try {
          const r = await lookAfterLog()
          console.log(`[activity] ${r.counted} days counted, ${r.checked} checked, ${r.problems} not as written`)
        }
        finally { await tellActivityAlerts() }
      })
      await boss.schedule(ACTIVITY_LOG_QUEUE, '40 2 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[activity] Could not start the nightly job:', err)
    }
  })
})
