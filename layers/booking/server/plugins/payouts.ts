import type { PgBoss } from 'pg-boss'
import { buildPayouts, PAYOUT_QUEUE } from '../utils/payoutList'

/**
 * The payout list (#46, D124): every Monday at 06:07 Accra time, what each
 * partner is owed up to Sunday joins their open payout. Moves no money.
 * A Monday missed while the server was down runs once when it is back, and
 * every build adds everything not on a payout yet.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PAYOUT_QUEUE))) await boss.createQueue(PAYOUT_QUEUE)
      await boss.work(PAYOUT_QUEUE, async () => {
        const r = await buildPayouts()
        console.log(`[payouts] list for ${r.weekOf} (up to ${r.upTo}): ${r.stops} stops on ${r.payouts.length} payouts, ${r.noRate} without a rate`)
      })
      // missed: once — a Monday the server was down for still gets its list when it comes back
      await boss.schedule(PAYOUT_QUEUE, '7 6 * * 1', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[payouts] Could not start the Monday list:', err)
    }
  })
})
