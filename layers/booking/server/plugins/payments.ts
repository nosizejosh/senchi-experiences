import type { PgBoss } from 'pg-boss'
import { PAYMENT_EVENT_QUEUE, PAYMENT_EVENT_SWEEP, PAYMENT_VERIFY_QUEUE, sweepPaymentEvents, verifyPayment } from '../utils/paymentJobs'
import { processPaymentEvent } from '../utils/settleCharge'

/**
 * Payment notices (#37): the webhook stores each Paystack notice and queues
 * it here. A failure (Paystack unreachable, a lock clash) throws, and
 * pg-boss retries with backoff; the five-minute sweep queues anything that
 * never reached the queue and marks notices that ran out of retries.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      for (const q of [PAYMENT_EVENT_QUEUE, PAYMENT_EVENT_SWEEP, PAYMENT_VERIFY_QUEUE]) if (!(await boss.getQueue(q))) await boss.createQueue(q)
      await boss.work<{ id: string }>(PAYMENT_EVENT_QUEUE, async (jobs) => {
        for (const job of jobs) {
          const note = await processPaymentEvent(job.data.id)
          console.log(`[payments] notice ${job.data.id}: ${note}`)
        }
      })
      await boss.work<{ reference: string }>(PAYMENT_VERIFY_QUEUE, async (jobs) => {
        for (const job of jobs) console.log(`[payments] checked ${job.data.reference}: ${await verifyPayment(job.data.reference)}`)
      })
      await boss.work(PAYMENT_EVENT_SWEEP, async () => {
        const c = await sweepPaymentEvents()
        if (c.queued || c.failed) console.log(`[payments] sweep: ${c.queued} queued again, ${c.failed} gave up`)
      })
      await boss.schedule(PAYMENT_EVENT_SWEEP, '*/5 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[payments] Could not start the payment jobs:', err)
    }
  })
})
