import type { PgBoss } from 'pg-boss'
import { RETENTION_QUEUE, retentionSweep } from '../utils/guestData'

/**
 * Guests' personal fields go after 24 months (by default) unless they book again (#433,
 * D134): on the 1st of each month at 03:23 Accra time, the retention job
 * forgets every guest old enough, as System → Guests and data does on
 * request. A month the server was down for runs once when it is back.
 * Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(RETENTION_QUEUE))) await boss.createQueue(RETENTION_QUEUE, { policy: 'singleton' })
      await boss.work(RETENTION_QUEUE, async () => {
        const r = await retentionSweep()
        console.log(`[retention] before ${r.cutoff}: ${r.forgotten} of ${r.guests} guests forgotten (${r.bookings} bookings, ${r.payers} shares paid, ${r.signups} sign-ups); kept ${r.keptCameBack} who came back, ${r.keptLive} with a trip still to come or money owed`)
      })
      await boss.schedule(RETENTION_QUEUE, '23 3 1 * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[retention] Could not start the monthly retention job:', err)
    }
  })
})
