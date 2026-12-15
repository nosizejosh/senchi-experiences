import type { PgBoss } from 'pg-boss'
import { LATE_ALERT_QUEUE, runLateAlerts } from '../utils/lateAlerts'

/**
 * Today items that turn red are told once (#397, D129): every minute, like
 * the partner deadline (D8), so an alert follows within a minute or two of
 * the red on Home.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(LATE_ALERT_QUEUE))) await boss.createQueue(LATE_ALERT_QUEUE, { policy: 'singleton' })
      await boss.work(LATE_ALERT_QUEUE, async () => {
        const r = await runLateAlerts()
        if (r.raised || r.told || r.notSent) console.log(`[late] ${r.raised} turned red, ${r.told} emailed, ${r.notSent} not sent, across ${r.hosts} hosts`)
      })
      await boss.schedule(LATE_ALERT_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[late] Could not start the late alerts:', err)
    }
  })
})
