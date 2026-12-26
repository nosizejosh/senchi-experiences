import { and, eq, gt, like, sql } from 'drizzle-orm'
import { auditLog, booking, payment, paymentRefund, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { resendInstance } from '~~/server/utils/drivers'
import { safeSubject } from '~~/server/utils/outbox'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { bookingMoney } from '../../shared/utils/payments'
import { receiptSettings } from '../../shared/utils/receipt'
import { bookingMessage, bookingSms, messageKindFor, type BookingMessageKind } from '../../shared/utils/bookingMessage'
import { owedBackPesewas } from './changesOwedBack'
import { bookingToken, linkDay } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { bookingView } from './bookingView'
import { receivedFor } from './transfers'
import { BookingError } from './submitBooking'
import { sendTemplate } from '~~/server/utils/messageLog'
import { reached } from '~~/server/utils/notify'
import { whatsappOn } from '~~/server/utils/whatsapp'
import { staffMessageWhatsApp } from '../../../messaging/shared/utils/guestMessages'

/** The same message again within this long is taken as a double tap and refused */
export const RESEND_GAP_MINUTES = 2

/**
 * Sends the guest their quote or their booking again (#378, D146), by
 * WhatsApp while it is on and they gave a number (#43), else by email
 * when they gave one, else by SMS to a Ghana mobile, always through the
 * outbox (D88): until messages are live only the allowlist gets it and the
 * rest is held. Recorded in the history as `booking.message_sent` with the
 * kind, channel and what happened, never the address or the text. The same
 * kind again within two minutes is refused (a double tap).
 */
export async function sendBookingMessage(organizationId: string, code: string, kind: BookingMessageKind, by: { userId: string }) {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(and(eq(booking.code, code), eq(booking.organizationId, organizationId))).limit(1)
  if (!b) throw new BookingError(404, 'Booking not found')
  const why = messageKindFor(b.status, kind)
  if (why) throw new BookingError(409, why)
  if (kind === 'quote' && b.quoteValidUntil && b.quoteValidUntil < new Date().toISOString().slice(0, 10)) throw new BookingError(409, `This quote ran out on ${b.quoteValidUntil}. Change it before sending it again.`)
  if (b.forgottenAt) throw new BookingError(409, 'This guest asked to be forgotten, so there is no one to send it to.')
  const channel: 'email' | 'sms' | null = b.contactEmail ? 'email' : b.contactPhone ? 'sms' : null
  if (!channel) throw new BookingError(409, 'The guest gave no email or phone number.')

  const s = receiptSettings()
  const missing = channel === 'email' ? s.missing : s.missing.filter(m => m !== 'NUXT_APP_NOTIFY_EMAIL')
  if (missing.length) throw new BookingError(503, `Messages aren't set up: ${missing.join(', ')} not set.`)

  const view = (await bookingView(b.id))!
  const [named] = await db.select({ name: theme.name }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)
  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, b.id)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b.id))
  ])
  const input = {
    kind,
    brand: s.brand,
    sellerName: s.sellerName,
    link: `${s.base}/booking/${b.code}?token=${encodeURIComponent(bookingToken(b.id, linkDay(b), await linkKeep()))}`,
    code: b.code,
    firstName: b.contactName.split(' ')[0] || b.contactName,
    occasion: named?.name ?? b.themeSlug,
    date: b.onDate,
    guests: b.guests,
    lines: view.lines.map(l => ({ label: l.label, date: l.date, amountPesewas: l.amountPesewas })),
    totalPesewas: b.totalPesewas,
    depositPesewas: b.depositPesewas,
    balancePesewas: b.balancePesewas,
    balanceDueDate: b.balanceDueDate,
    quoteValidUntil: b.quoteValidUntil,
    quoteNote: b.quoteNote,
    // On credit, bank transfers count and money on its way back is owed again: what the link asks for (#844, D342)
    netPaidPesewas: b.onCreditAt ? await receivedFor(db, b.id) : bookingMoney(payments, refunds).netPesewas - await owedBackPesewas(db, b.id)
  }

  // One send at a time per booking and kind: two taps or two tabs wait here, and the second finds the first in the history
  return await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`booking-message:${code}:${kind}`}))`)
    const since = new Date(Date.now() - RESEND_GAP_MINUTES * 60_000)
    // Only a message that went (or the outbox held) counts: a failed send can be tried again straight away
    const [recent] = await db.select({ id: auditLog.id }).from(auditLog).where(and(
      eq(auditLog.targetType, 'booking'), eq(auditLog.targetId, code), eq(auditLog.action, 'booking.message_sent'), eq(auditLog.status, 'success'),
      gt(auditLog.createdAt, since), like(auditLog.details, `%"kind":"${kind}"%`)
    )).limit(1)
    if (recent) throw new BookingError(429, `That was sent less than ${RESEND_GAP_MINUTES} minutes ago. Wait a moment before sending it again.`)
    return await deliver()
  })

  async function deliver() {
  if (!b) throw new BookingError(404, 'Booking not found')
  let result: 'sent' | 'held' | 'failed' | 'not_configured' | 'no_address'
  let error: string | null = null
  let viaWhatsApp: 'sent' | 'held' | null = null
  if (b.contactPhone && whatsappOn()) {
    const w = await sendTemplate({ bookingId: b.id, code, audience: 'guest', kind: kind === 'quote' ? 'quote_ready' : 'booking_details', subject: `${b.id}:${Date.now()}` }, b.contactPhone, staffMessageWhatsApp(input), bookingSms(input))
    if (reached(w.outcome)) {
      const went = w.outcome === 'held' ? 'held' as const : 'sent' as const
      await logAuditEvent({ userId: by.userId, category: 'booking', action: 'booking.message_sent', targetType: 'booking', targetId: code, status: 'success', details: JSON.stringify({ kind, channel: 'whatsapp', result: went }) })
      // The email still goes as the copy (D148): it has the stops and the note, and it's there if WhatsApp can't deliver
      if (channel !== 'email') return { result: went, channel: 'whatsapp' as const }
      viaWhatsApp = went
    }
  }
  if (channel === 'sms') {
    const r = await sendSms(b.contactPhone!, gsmText(bookingSms(input)), `${kind === 'quote' ? 'Quote' : 'Booking'} for ${b.code}`)
    // An unclear answer counts as sent: a second text is worse than a missing one
    result = r.status === 'unclear' ? 'sent' : r.status
    error = r.status === 'sent' ? null : r.error ?? null
  }
  else {
    const msg = bookingMessage(input)
    // Resend drops a repeat of the same key: a retry after a timeout in the same two minutes can't send twice
    const bucket = Math.floor(Date.now() / (RESEND_GAP_MINUTES * 60_000))
    const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to: b.contactEmail!, subject: msg.subject, text: msg.text }, { idempotencyKey: `booking-${kind}-${code}-${bucket}` })
      .catch((err: Error) => ({ data: null, error: { name: 'thrown', message: err.message } }))
    if (res.error) {
      result = (res.error as { name?: string }).name === 'missing_api_key' ? 'not_configured' : 'failed'
      error = safeSubject(String(res.error.message))
    }
    else result = res.data?.id === 'outbox' ? 'held' : 'sent'
  }
  await logAuditEvent({ userId: by.userId, category: 'booking', action: 'booking.message_sent', targetType: 'booking', targetId: code, status: result === 'sent' || result === 'held' ? 'success' : 'failure', details: JSON.stringify({ kind, channel, result }) })
  if (viaWhatsApp) return { result: viaWhatsApp, channel: 'whatsapp' as const }
  if (result === 'failed' || result === 'not_configured' || result === 'no_address') {
    throw new BookingError(502, `Not sent${error ? `: ${error}` : ''}. It's in the history; try again later, or WhatsApp the guest.`)
  }
  return { result, channel }
  }
}

