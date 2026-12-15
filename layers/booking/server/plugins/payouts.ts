import type { PgBoss } from 'pg-boss'
import { buildPayouts, PAYOUT_QUEUE } from '../utils/payoutList'

/**
 * The payout list (#46, D124): every Monday at 06:07 Accra time, what each
 * partner is owed up to Sunday joins their open payout. Moves no money.
 * Missed runs catch up: the next build adds everything not on a payout yet.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PAYOUT_QUEUE))) await boss.createQueue(PAYOUT_QUEUE)
      await boss.work(PAYOUT_QUEUE, async () => {
        const r = await buildPayouts()
        console.log(`[payouts] list for ${r.weekOf} (up to ${r.upTo}): ${r.stops} stops on ${r.payouts.length} payouts, ${r.noRate} without a rate`)
      })
      await boss.schedule(PAYOUT_QUEUE, '7 6 * * 1', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[payouts] Could not start the Monday list:', err)
    }
  })
})
