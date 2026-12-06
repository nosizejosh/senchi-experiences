import { and, eq, lt, sql } from 'drizzle-orm'
import { payment, paymentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { verifyTransaction } from '../../../payments/server/utils/paystack'
import { processPaymentEvent, settleCharge } from './settleCharge'
import { raiseAttention } from './attention'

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
  return { queued: waiting.length, failed: failed.length }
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
