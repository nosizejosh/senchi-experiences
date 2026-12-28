import type { PgBoss } from 'pg-boss'
import { lookAfterLog } from '../utils/activityLog'
import { tellActivityAlerts } from '../utils/activityAlerts'
import { lookForJumps } from '../utils/activityJumps'
import { flushAgentCalls } from '../utils/agentCalls'

export const ACTIVITY_LOG_QUEUE = 'activity.log'
export const ACTIVITY_JUMPS_QUEUE = 'activity.jumps'

/**
 * The event log looked after once a night, 02:40 in Accra (#1035, D425): the
 * day that is over counted, the days checked, what is past its time taken
 * out, and the team told of anything wrong. A night the server was down for
 * is made up when it is back. And every hour, today compared with a usual day
 * (#1036, D426), which also sends any alert a refused email left. Logs counts
 * only.
 */
export default defineNitroPlugin((nitroApp) => {
  const timer = setInterval(() => void flushAgentCalls(), 60_000)
  timer.unref?.()
  nitroApp.hooks.hook('close', async () => {
    clearInterval(timer)
    await flushAgentCalls()
  })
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
      if (!(await boss.getQueue(ACTIVITY_JUMPS_QUEUE))) await boss.createQueue(ACTIVITY_JUMPS_QUEUE, { policy: 'singleton' })
      await boss.work(ACTIVITY_JUMPS_QUEUE, async () => {
        for (const j of await lookForJumps()) console.warn(`[activity] ${j.kind}: ${j.count} today, ${j.usual} is usual`)
        await tellActivityAlerts()
      })
      await boss.schedule(ACTIVITY_JUMPS_QUEUE, '17 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[activity] Could not start the nightly job:', err)
    }
  })
})
