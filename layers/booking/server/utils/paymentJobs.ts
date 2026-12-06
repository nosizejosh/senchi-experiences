import { and, eq, lt, sql } from 'drizzle-orm'
import { paymentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { processPaymentEvent } from './settleCharge'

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
  for (const f of failed) console.error(`[payments] Gave up on a Paystack notice for ${f.reference ?? 'no reference'}; see System → Payments`)
  const waiting = await db.select({ id: paymentEvent.id }).from(paymentEvent)
    .where(and(eq(paymentEvent.state, 'received'), lt(paymentEvent.receivedAt, sql`now() - interval '2 minutes'`))).limit(100)
  for (const w of waiting) await queuePaymentEvent(w.id)
  return { queued: waiting.length, failed: failed.length }
}
