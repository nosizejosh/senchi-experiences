import type { PgBoss } from 'pg-boss'
import { PARTNER_TIMEOUT_QUEUE, sweepPartnerTimeouts } from '../utils/partnerAnswers'

/**
 * Partner timeouts (#38, D80): every minute, an asked line on a paid booking
 * whose partner hasn't answered by `partner_due_at` ends the booking and
 * refunds it in full.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PARTNER_TIMEOUT_QUEUE))) await boss.createQueue(PARTNER_TIMEOUT_QUEUE)
      await boss.work(PARTNER_TIMEOUT_QUEUE, async () => {
        for (const line of await sweepPartnerTimeouts()) console.log(`[bookings] partner timeout ${line}`)
      })
      await boss.schedule(PARTNER_TIMEOUT_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[bookings] Could not start the partner timeouts:', err)
    }
  })
})
