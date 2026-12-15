import { and, eq } from 'drizzle-orm'
import { booking, bookingPayer, payment, paymentRefund, receipt } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { bookingMoney } from '../../shared/utils/payments'
import { receiptMessage } from '../../shared/utils/receipt'
import { bookingToken } from './bookingLink'

export const RECEIPT_QUEUE = 'receipts.send'
export type ReceiptKind = 'payment' | 'refund'

/**
 * Queues a receipt (#41, D101) once a payment is verified with Paystack or a
 * refund is processed. Never throws: the money step has happened, and a
 * missed receipt must not undo or retry it. Without the job queue it sends
 * straight away.
 */
export async function queueReceipt(kind: ReceiptKind, id: string): Promise<void> {
  try {
    const boss = await usePgBoss()
    await boss.send(RECEIPT_QUEUE, { kind, id }, { singletonKey: `${kind}:${id}`, retryLimit: 5, retryDelay: 60, retryBackoff: true })
  }
  catch {
    await sendReceipt(kind, id).catch(err => console.error(`[receipts] ${kind} ${id}: ${(err as Error).message}`))
  }
}

/** Settings the receipt is built from; anything missing means it isn't sent (D101: never written into code) */
export function receiptSettings() {
  const config = useRuntimeConfig()
  const from = String(config.public.appNotifyEmail || '').trim()
  const appName = String(config.public.appName || '').trim()
  const sellerName = String(process.env.NUXT_PUBLIC_SELLER_NAME || '').trim()
  const base = String(config.public.baseURL || '').trim().replace(/\/$/, '')
  const missing = [!from && 'NUXT_APP_NOTIFY_EMAIL', !appName && 'NUXT_APP_NAME', !sellerName && 'NUXT_PUBLIC_SELLER_NAME', !base && 'NUXT_APP_URL'].filter(Boolean) as string[]
  return { from, appName, sellerName, base, missing }
}

/**
 * Sends one receipt, once (#41, D101): to the payer who paid (the organiser
 * is payer 1; their email is on the booking), through the outbox (D88), so
 * until sending is live only the allowlist gets it and the rest is `held`.
 * Recorded in `receipt` by kind, subject and channel: a repeat does nothing.
 * Logs carry the booking code and kind only.
 */
export async function sendReceipt(kind: ReceiptKind, id: string): Promise<string> {
  const db = getAdminDB()
  const refund = kind === 'refund' ? (await db.select().from(paymentRefund).where(eq(paymentRefund.id, id)).limit(1))[0] : null
  if (kind === 'refund' && refund?.status !== 'processed') return 'nothing to send: the refund isn\'t processed'
  const payId = kind === 'payment' ? id : refund!.paymentId
  const [pay] = await db.select().from(payment).where(eq(payment.id, payId)).limit(1)
  if (!pay || pay.status !== 'success') return 'nothing to send: the payment isn\'t verified'
  const [b] = await db.select().from(booking).where(eq(booking.id, pay.bookingId)).limit(1)
  const [payer] = await db.select().from(bookingPayer).where(eq(bookingPayer.id, pay.payerId)).limit(1)
  if (!b || !payer) return 'nothing to send: no booking'

  const [row] = await db.insert(receipt).values({ organizationId: b.organizationId, bookingId: b.id, kind, subjectId: id, channel: 'email' })
    .onConflictDoNothing({ target: [receipt.kind, receipt.subjectId, receipt.channel] }).returning({ id: receipt.id })
  const [rec] = row ? [row] : await db.select({ id: receipt.id, status: receipt.status }).from(receipt).where(and(eq(receipt.kind, kind), eq(receipt.subjectId, id), eq(receipt.channel, 'email'))).limit(1) as Array<{ id: string, status?: string }>
  if (!row && rec?.status && rec.status !== 'failed' && rec.status !== 'sending') return `already ${rec.status}`
  const mark = (status: string, extra: Partial<typeof receipt.$inferInsert> = {}) =>
    db.update(receipt).set({ status, ...extra }).where(eq(receipt.id, rec!.id))

  const to = payer.isOrganiser ? b.contactEmail : payer.email
  if (!to) {
    await mark('no_address', { error: 'The payer gave no email' })
    return 'no email for this payer'
  }
  const s = receiptSettings()
  if (s.missing.length) {
    await mark('not_configured', { error: `Not set: ${s.missing.join(', ')}` })
    return `not sent: ${s.missing.join(', ')} not set`
  }

  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, b.id)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  ])
  const money = bookingMoney(payments, refunds)
  const ended = ['expired', 'cancelled', 'refunded'].includes(b.status)
  const msg = receiptMessage({
    kind,
    appName: s.appName,
    sellerName: s.sellerName,
    link: `${s.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, b.onDate))}`,
    code: b.code,
    tripDate: b.onDate,
    amountPesewas: kind === 'payment' ? pay.amountPesewas : refund!.amountPesewas,
    reference: pay.reference,
    at: kind === 'payment' ? (pay.paidAt ?? new Date()) : (refund!.updatedAt ?? new Date()),
    channel: pay.channel,
    paidPesewas: money.paidPesewas,
    refundedPesewas: money.refundedPesewas,
    totalPesewas: b.totalPesewas,
    balancePesewas: money.paidPesewas - money.refundedPesewas < (b.totalPesewas ?? 0) ? (b.totalPesewas ?? 0) - (money.paidPesewas - money.refundedPesewas) : 0,
    balanceDueDate: b.balanceDueDate,
    ended: kind === 'payment' && ended
  })
  const res = await resendInstance.emails.send({ from: `${s.appName} <${s.from}>`, to, subject: msg.subject, text: msg.text })
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await mark('not_configured', { error: 'NUXT_RESEND_API_KEY not set' })
      return 'not sent: email is not configured'
    }
    await mark('failed', { error: String(res.error.message).slice(0, 300) })
    throw new Error(`Email refused for ${b.code}: ${res.error.message}`)
  }
  // The outbox kept it back: sending isn't live and the address isn't on the allowlist (D88)
  if (res.data?.id === 'outbox') {
    await mark('held', { error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' })
    return `held for ${b.code}`
  }
  await mark('sent', { providerId: res.data?.id ?? null, sentAt: new Date(), error: null })
  return `sent for ${b.code}`
}
