import { and, eq, lt, sql } from 'drizzle-orm'
import { payment, paymentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { verifyTransaction } from '../../../payments/server/utils/paystack'
import { processPaymentEvent, settleCharge } from './settleCharge'
import { raiseAttention } from './attention'
import { sweepStuckPayouts } from './payoutList'
import { sweepUnearnedShares } from './splitCheckout'

/** One job per stored Paystack notice (#37) */
export const PAYMENT_EVENT_QUEUE = 'payments.event'
/** Every five minutes: queue notices still waiting (the queue was down) and give up on ones retried too often */
export const PAYMENT_EVENT_SWEEP = 'payments.event-sweep'
/** Retries for one notice before it is marked failed for a person to look at */
export const PAYMENT_EVENT_RETRIES = 8

/**
 * Hands a stored notice to the job worker. Never throws: the notice is
 * already stored, and the sweep queues anything left waiting. Without a
 * worker (no database URL, local runs) it processes at once.
 */
export async function queuePaymentEvent(id: string) {
  try {
    const boss = await usePgBoss()
    await boss.send(PAYMENT_EVENT_QUEUE, { id }, { retryLimit: PAYMENT_EVENT_RETRIES, retryDelay: 20, retryBackoff: true })
  }
  catch {
    await processPaymentEvent(id).catch(err => console.error('[payments] Notice processing failed; the sweep will retry:', (err as Error).message))
  }
}

/** Notices left `received` for two minutes are queued again; after the retries they are `failed` */
export async function sweepPaymentEvents() {
  const db = getAdminDB()
  const failed = await db.update(paymentEvent).set({ state: 'failed', note: sql`coalesce(${paymentEvent.note}, 'gave up after retries')` })
    .where(and(eq(paymentEvent.state, 'received'), sql`${paymentEvent.attempts} > ${PAYMENT_EVENT_RETRIES}`)).returning({ id: paymentEvent.id, reference: paymentEvent.reference })
  for (const f of failed) {
    console.error(`[payments] Gave up on a Paystack notice for ${f.reference ?? 'no reference'}; see System → Payments`)
    await raiseAttention({ kind: 'notice_failed', key: `notice_failed:${f.id}`, reference: f.reference, detail: 'A Paystack notice failed every retry for about an hour and was set aside. Card 5 shows the reason.' })
  }
  const waiting = await db.select({ id: paymentEvent.id }).from(paymentEvent)
    .where(and(eq(paymentEvent.state, 'received'), lt(paymentEvent.receivedAt, sql`now() - interval '2 minutes'`))).limit(100)
  for (const w of waiting) await queuePaymentEvent(w.id)
  // A refund reserved but never sent to Paystack (the process stopped in between, #323): tell Josh, never resend on our own,
  // because Paystack may have taken it before the stop and a second send would refund twice
  const unsent = (await db.execute(sql`
    select r.id, r.amount_pesewas, p.reference, b.code from payment_refund r
    join payment p on p.id = r.payment_id join booking b on b.id = r.booking_id
    where r.status = 'pending' and r.paystack_refund_id is null and r.created_at < now() - interval '10 minutes'
      -- One already raised (its answer was unclear, #752) stays pending: it must not crowd out a new one
      and not exists (select 1 from money_attention a where a.dedupe_key = 'refund_unsent:' || r.id)
    order by r.created_at limit 50
  `)).rows as Array<{ id: string, amount_pesewas: number, reference: string, code: string }>
  for (const u of unsent) {
    await raiseAttention({ kind: 'refund_not_started', key: `refund_unsent:${u.id}`, bookingCode: u.code, reference: u.reference, amountPesewas: u.amount_pesewas, detail: 'A refund was recorded as owed and Paystack\'s answer to it was never kept (the server may have restarted), so it may or may not have gone. Look for it in Paystack before refunding by hand.' })
  }
  // Pay-now transfers with no answer for 30 minutes (#46)
  const stuckPayouts = await sweepStuckPayouts()
  await sweepUnearnedShares()
  return { queued: waiting.length, failed: failed.length, unsentRefunds: unsent.length, stuckPayouts }
}

/** Verifying a payment the guest came back from (#36), in case the notice is slow */
export const PAYMENT_VERIFY_QUEUE = 'payments.verify'
const lastVerify = new Map<string, number>()

/** At most once every 20 seconds per reference; never throws */
export async function queueVerify(reference: string) {
  const now = Date.now()
  if (now - (lastVerify.get(reference) ?? 0) < 20_000) return
  lastVerify.set(reference, now)
  if (lastVerify.size > 5_000) for (const [k, t] of lastVerify) if (now - t > 60_000) lastVerify.delete(k)
  try {
    const boss = await usePgBoss()
    await boss.send(PAYMENT_VERIFY_QUEUE, { reference }, { retryLimit: 2, retryDelay: 10 })
  }
  catch {
    await verifyPayment(reference).catch(() => {})
  }
}

/**
 * Asks Paystack about one of our payments and applies it if it succeeded,
 * the same way a notice is applied (`settleCharge`). A failed charge marks
 * the attempt failed; "abandoned" or "pending" (the guest is still on
 * Paystack's page, or a mobile-money prompt is open) changes nothing.
 */
export async function verifyPayment(reference: string): Promise<string> {
  const db = getAdminDB()
  const [p] = await db.select({ status: payment.status }).from(payment).where(eq(payment.reference, reference)).limit(1)
  if (!p || p.status !== 'initialized') return 'nothing to check'
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  const v = await verifyTransaction(reference, secretKey)
  if (v.status === 'success') return settleCharge(reference, v)
  if (v.status === 'failed') {
    await db.update(payment).set({ status: 'failed' }).where(and(eq(payment.reference, reference), eq(payment.status, 'initialized')))
    return 'failed'
  }
  return v.status
}
