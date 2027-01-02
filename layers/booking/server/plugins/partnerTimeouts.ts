import type { PgBoss } from 'pg-boss'
import { PARTNER_TIMEOUT_QUEUE, sweepPartnerTimeouts } from '../utils/partnerAnswers'
import { notifyPartnerAsks } from '../utils/partnerPortal'
import { notifyPartnerMoves, tellMoveAnswers, tellWarningsAgain } from '../utils/weatherPlans'
import { invoiceStayOrders } from '../utils/corporate'
import { endOrders, tellHostChanges, tellHostOrders, tellLateOrders, tellPartnerChanges, tellPartnerOrders } from '../utils/inStayOrders'
import { askPartPayers, endChanges, notifyChangeAsks, raiseUntoldOutcomes, refundEndedParts, tellChangeEvents, tellRefundsToSend } from '../utils/weatherChanges'

/**
 * Partner timeouts (#38, D80): every minute, an asked line on a paid booking
 * whose partner hasn't answered by `partner_due_at` ends the booking and
 * refunds it in full. First, partners are told about new asks (#64, D168)
 * and about moves guests asked for because of the weather (#135, D181),
 * and guests about the answers to their moves (#536, D229) and a warning
 * WhatsApp still owes them (#831, D362); weather changes
 * (#590, D261) end when unpaid by their deadline, suppliers are told of new
 * asks, guests of each step, and staff of money to send back. A failure there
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
        try {
          for (const line of await tellWarningsAgain()) console.log(`[bookings] guest warned again ${line}`)
        }
        catch (err) {
          console.error('[bookings] Could not send a weather warning again (#831):', String((err as Error)?.message ?? err).slice(0, 160))
        }
        // Weather changes (#590, D261): ending first, so a change past its deadline is never told as held
        for (const [what, job] of [['end weather changes', endChanges], ['refund parts of ended weather changes', refundEndedParts], ['ask payers for their part of weather changes', askPartPayers], ['tell suppliers of weather changes', notifyChangeAsks], ['tell guests of weather changes', tellChangeEvents], ['raise weather outcomes nobody heard', raiseUntoldOutcomes], ['tell staff of weather refunds to send', tellRefundsToSend]] as const) {
          try {
            for (const line of await job()) console.log(`[bookings] weather change ${line}`)
          }
          catch (err) {
            console.error(`[bookings] Could not ${what} (#590):`, String((err as Error)?.message ?? err).slice(0, 160))
          }
        }
        // In-stay orders (#66, D310, D311): unpaid ones let go; the host's phones, partners and, when nobody has looked, the host's owners told
        for (const [what, job] of [['end unpaid in-stay orders', endOrders], ['tell the host of in-stay orders', tellHostOrders], ['tell partners of in-stay orders', tellPartnerOrders], ['tell the host of orders moved or called off', () => tellHostChanges()], ['tell partners of orders moved or called off', () => tellPartnerChanges()], ['tell owners of orders not seen', tellLateOrders], ['put a stay\'s orders on its company\'s invoice', invoiceStayOrders]] as const) {
          try {
            for (const line of await job()) console.log(`[in-stay] ${line}`)
          }
          catch (err) {
            console.error(`[in-stay] Could not ${what} (#66):`, String((err as Error)?.message ?? err).slice(0, 160))
          }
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
