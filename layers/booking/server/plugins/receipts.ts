import type { PgBoss } from 'pg-boss'
import { RECEIPT_QUEUE, sendReceipt, type ReceiptKind } from '../utils/receipts'

/** Sends each receipt once a payment is verified or a refund processed (#41, D101) */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      // stately: at most one waiting and one running per receipt (singletonKey); the row's claim guards the rest
      if (!(await boss.getQueue(RECEIPT_QUEUE))) await boss.createQueue(RECEIPT_QUEUE, { policy: 'stately' })
      await boss.work<{ kind: ReceiptKind, id: string }>(RECEIPT_QUEUE, async (jobs) => {
        for (const job of jobs) console.log(`[receipts] ${job.data.kind}: ${await sendReceipt(job.data.kind, job.data.id)}`)
      })
    }
    catch (err) {
      console.error('[receipts] Could not start the receipts:', err)
    }
  })
})
