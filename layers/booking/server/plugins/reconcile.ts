import type { PgBoss } from 'pg-boss'
import { RECONCILE_QUEUE, reconcileDay, yesterday } from '../utils/reconcile'

/**
 * The daily check with Paystack (#312, D82): at 02:13 Accra time, yesterday's
 * transactions against our payments. A failed run is kept as `failed`; run
 * it again from System → Payments.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(RECONCILE_QUEUE))) await boss.createQueue(RECONCILE_QUEUE)
      await boss.work(RECONCILE_QUEUE, async () => {
        const r = await reconcileDay(yesterday())
        console.log(`[payments] daily check ${r.day}: ${r.status}, ${r.transactions} at Paystack, ${r.matched} matched, ${r.settled} settled, ${r.problems.length} to look at`)
      })
      await boss.schedule(RECONCILE_QUEUE, '13 2 * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[payments] Could not start the daily check:', err)
    }
  })
})
