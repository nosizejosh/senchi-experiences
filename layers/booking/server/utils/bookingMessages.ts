import { and, eq, sql } from 'drizzle-orm'
import { booking, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { resendInstance } from '~~/server/utils/drivers'
import { safeSubject } from '~~/server/utils/outbox'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { receiptSettings } from '../../shared/utils/receipt'
import { bookingMessage, bookingSms, messageKindFor, type BookingMessageKind } from '../../shared/utils/bookingMessage'
import { bookingToken, linkDay } from './bookingLink'
import { linkKeep } from './retentionPeriods'
import { bookingView } from './bookingView'
import { leftFor } from './owed'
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
  const owed = await leftFor(db, b)
  const [named] = await db.select({ name: theme.name }).from(theme).where(eq(theme.slug, b.themeSlug)).limit(1)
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
    // What the link asks for (#918, D391)
    leftPesewas: owed.leftPesewas ?? 0,
    towardPesewas: owed.towardPesewas
  }

  // One send at a time per booking and kind: two taps or two tabs wait here, and the second finds when the first went
  return await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`booking-message:${code}:${kind}`}))`)
    // Only a message that went (or the outbox held) counts: a failed send can be tried again straight away
    const [recent] = await db.select({ id: booking.id }).from(booking)
      .where(and(eq(booking.id, b.id), sql`(${booking.messagesSent}->>${kind})::timestamptz > now() - make_interval(mins => ${RESEND_GAP_MINUTES})`)).limit(1)
    if (recent) throw new BookingError(429, `That was sent less than ${RESEND_GAP_MINUTES} minutes ago. Wait a moment before sending it again.`)
    return await deliver()
  })

  /** When this kind last went: what the gap above reads */
  async function went() {
    await db.update(booking).set({ messagesSent: sql`coalesce(${booking.messagesSent}, '{}'::jsonb) || jsonb_build_object(${kind}::text, now())` }).where(eq(booking.id, b!.id))
  }

  async function deliver() {
  if (!b) throw new BookingError(404, 'Booking not found')
  let result: 'sent' | 'held' | 'failed' | 'not_configured' | 'no_address'
  let error: string | null = null
  let viaWhatsApp: 'sent' | 'held' | null = null
  if (b.contactPhone && whatsappOn()) {
    const w = await sendTemplate({ bookingId: b.id, code, audience: 'guest', kind: kind === 'quote' ? 'quote_ready' : 'booking_details', subject: `${b.id}:${Date.now()}` }, b.contactPhone, staffMessageWhatsApp(input), bookingSms(input))
    if (reached(w.outcome)) {
      const how = w.outcome === 'held' ? 'held' as const : 'sent' as const
      await went()
      await trace({ action: 'booking.message_sent', userId: by.userId, subject: { type: 'booking', id: code }, facts: { kind, channel: 'whatsapp', result: how } })
      // The email still goes as the copy (D148): it has the stops and the note, and it's there if WhatsApp can't deliver
      if (channel !== 'email') return { result: how, channel: 'whatsapp' as const }
      viaWhatsApp = how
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
  if (result === 'sent' || result === 'held') await went()
  await trace({ action: 'booking.message_sent', userId: by.userId, subject: { type: 'booking', id: code }, outcome: result === 'sent' || result === 'held' ? 'success' : 'failure', facts: { kind, channel, result } })
  if (viaWhatsApp) return { result: viaWhatsApp, channel: 'whatsapp' as const }
  if (result === 'failed' || result === 'not_configured' || result === 'no_address') {
    throw new BookingError(502, `Not sent${error ? `: ${error}` : ''}. It's in the history; try again later, or WhatsApp the guest.`)
  }
  return { result, channel }
  }
}

