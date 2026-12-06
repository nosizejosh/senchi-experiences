import type { PgBoss } from 'pg-boss'
import { HOLD_SWEEP_QUEUE, sweepExpiredHolds } from '../utils/holdSweep'

/**
 * Hold sweep (#35): every minute, mark run-out holds expired and expire
 * bookings that weren't paid in time. Only tidying: free space already
 * ignores expired holds.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(HOLD_SWEEP_QUEUE))) await boss.createQueue(HOLD_SWEEP_QUEUE)
      await boss.work(HOLD_SWEEP_QUEUE, async () => {
        const c = await sweepExpiredHolds()
        if (c.slots || c.bookings) console.log(`[holds] ${c.slots} slots freed, ${c.bookings} bookings expired`)
      })
      await boss.schedule(HOLD_SWEEP_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[holds] Could not start the hold sweep:', err)
    }
  })
})
