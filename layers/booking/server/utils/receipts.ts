import { and, eq, sql } from 'drizzle-orm'
import { booking, bookingPayer, payment, paymentRefund, receipt } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { safeSubject } from '~~/server/utils/outbox'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { bookingMoney } from '../../shared/utils/payments'
import { receiptMessage, receiptSettings, receiptSms, type ReceiptInput } from '../../shared/utils/receipt'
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

/**
 * Sends one receipt, once (#41, D101): to the payer who paid (the organiser
 * is payer 1; their email is on the booking), through the outbox (D88), so
 * until sending is live only the allowlist gets it and the rest is `held`.
 * A payer with no email gets it by SMS (#44, D102). Recorded in `receipt` by
 * kind, subject and channel: a repeat does nothing.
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
  const s = receiptSettings()
  // Email when the payer gave one; otherwise SMS to their phone (#44, D102); a payer with neither gets none
  const email = payer.isOrganiser ? b.contactEmail : payer.email
  const phone = payer.isOrganiser ? b.contactPhone : payer.phone
  // A receipt already started keeps its channel, so a detail changed between retries can't send it twice
  const [earlier] = await db.select({ channel: receipt.channel }).from(receipt).where(and(eq(receipt.kind, kind), eq(receipt.subjectId, id))).limit(1)
  const channel: 'email' | 'sms' = (earlier?.channel as 'email' | 'sms' | undefined) ?? (email || !phone ? 'email' : 'sms')

  // Claimed atomically: a new row, or one that failed, wasn't configured, or was left sending for 10 minutes (a crash).
  // Two jobs at once (a retried notice, two servers during a deploy) can't both send
  const [fresh] = await db.insert(receipt).values({ organizationId: b.organizationId, bookingId: b.id, kind, subjectId: id, channel })
    .onConflictDoNothing({ target: [receipt.kind, receipt.subjectId, receipt.channel] }).returning({ id: receipt.id })
  const claimed = fresh ?? (await db.execute(sql`
    update receipt set status = 'sending', error = null, updated_at = now()
    where kind = ${kind} and subject_id = ${id}::uuid and channel = ${channel}
      and (status in ('failed', 'not_configured') or (status = 'sending' and updated_at < now() - interval '10 minutes'))
    returning id`)).rows[0] as { id: string } | undefined
  if (!claimed) return 'already sent, held or being sent'
  const mark = (status: string, extra: Partial<typeof receipt.$inferInsert> = {}) =>
    db.update(receipt).set({ status, ...extra }).where(eq(receipt.id, claimed.id))

  if (!email && !phone) {
    await mark('no_address', { error: 'The payer gave no email or phone' })
    return 'no email or phone for this payer'
  }
  // SMS needs everything but the sender email
  const missing = channel === 'email' ? s.missing : s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
  if (missing.length) {
    await mark('not_configured', { error: `Not set: ${missing.join(', ')}` })
    return `not sent: ${missing.join(', ')} not set`
  }

  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, b.id)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  ])
  const money = bookingMoney(payments, refunds)
  // This payment is going straight back: the booking had ended, or it was more than the booking needed (D71)
  const goingBack = kind === 'payment' ? refunds.find(r => r.paymentId === pay.id && r.status !== 'failed' && (r.reason === 'late_payment' || r.reason === 'overpaid'))?.reason ?? null : null
  const input: ReceiptInput = {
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
    balanceDueDate: b.balanceDueDate,
    goingBack: goingBack as 'late_payment' | 'overpaid' | null
  }

  if (channel === 'sms') {
    if (!phone) {
      await mark('no_address', { error: 'The payer gave no phone' })
      return 'no phone for this payer'
    }
    const r = await sendSms(phone, gsmText(receiptSms(input)), `${kind === 'payment' ? 'Receipt' : 'Refund'} for ${b.code}`)
    if (r.status === 'failed') {
      // A clear refusal: nothing went out, so the job retries
      await mark('failed', { error: r.error })
      throw new Error(`SMS refused for ${b.code}: ${r.error}`)
    }
    // An unclear answer counts as sent and is never resent: a second text is worse than a missing one
    if (r.status === 'unclear') await mark('sent', { sentAt: new Date(), error: r.error })
    else await mark(r.status, r.status === 'sent' ? { providerId: r.id ?? null, sentAt: new Date(), error: null } : { error: r.error })
    return `${r.status} by SMS for ${b.code}`
  }

  const msg = receiptMessage(input)
  // Resend drops a repeat of the same key, as a last guard behind the claim
  const res = await resendInstance.emails.send({ from: `${s.appName} <${s.from}>`, to: email!, subject: msg.subject, text: msg.text }, { idempotencyKey: `receipt-${kind}-${id}` })
  if (res.error) {
    if ((res.error as { name?: string }).name === 'missing_api_key') {
      await mark('not_configured', { error: 'NUXT_RESEND_API_KEY not set' })
      return 'not sent: email is not configured'
    }
    // The provider's words, without any address or number it might echo back
    const why = safeSubject(String(res.error.message))
    await mark('failed', { error: why })
    throw new Error(`Email refused for ${b.code}: ${why}`)
  }
  // The outbox kept it back: sending isn't live and the address isn't on the allowlist (D88)
  if (res.data?.id === 'outbox') {
    await mark('held', { error: 'Held by the outbox: NUXT_MESSAGES_LIVE is off' })
    return `held for ${b.code}`
  }
  await mark('sent', { providerId: res.data?.id ?? null, sentAt: new Date(), error: null })
  return `sent for ${b.code}`
}
