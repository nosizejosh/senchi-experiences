import type { PgBoss } from 'pg-boss'
import { PARTNER_TIMEOUT_QUEUE, sweepPartnerTimeouts } from '../utils/partnerAnswers'
import { notifyPartnerAsks } from '../utils/partnerPortal'
import { notifyPartnerMoves, tellMoveAnswers } from '../utils/weatherPlans'

/**
 * Partner timeouts (#38, D80): every minute, an asked line on a paid booking
 * whose partner hasn't answered by `partner_due_at` ends the booking and
 * refunds it in full. First, partners are told about new asks (#64, D168)
 * and about moves guests asked for because of the weather (#135, D181),
 * and guests about the answers to their moves (#536, D229); a failure there
 * never holds up the timeouts.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PARTNER_TIMEOUT_QUEUE))) await boss.createQueue(PARTNER_TIMEOUT_QUEUE)
      await boss.work(PARTNER_TIMEOUT_QUEUE, async () => {
        try {
          for (const line of await notifyPartnerAsks()) console.log(`[bookings] partner told ${line}`)
        }
        catch (err) {
          console.error('[bookings] Could not tell partners about new asks:', String((err as Error)?.message ?? err).slice(0, 160))
        }
        try {
          for (const line of await notifyPartnerMoves()) console.log(`[bookings] partner told of a move ${line}`)
        }
        catch (err) {
          console.error('[bookings] Could not tell partners about moves (#135):', String((err as Error)?.message ?? err).slice(0, 160))
        }
        try {
          for (const line of await tellMoveAnswers()) console.log(`[bookings] guest told a move's answer ${line}`)
        }
        catch (err) {
          console.error('[bookings] Could not tell guests about move answers (#536):', String((err as Error)?.message ?? err).slice(0, 160))
        }
        for (const line of await sweepPartnerTimeouts()) console.log(`[bookings] partner timeout ${line}`)
      })
      await boss.schedule(PARTNER_TIMEOUT_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[bookings] Could not start the partner timeouts:', err)
    }
  })
})
