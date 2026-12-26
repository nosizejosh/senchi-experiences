import { and, eq, sql } from 'drizzle-orm'
import { booking, bookingLine, bookingPayer, payment, paymentRefund } from '~~/server/database/schema'
import type { BookingStatus } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { bookingMoney, paymentNet } from '../../shared/utils/payments'
import { splitPaidInFull } from '../../shared/utils/split'
import { RefundUnclear } from '../../../payments/server/utils/paystack'
import { prepareRefund, sendRefund, type PreparedRefund } from './refundPayment'
import { BookingError } from './submitBooking'
import { raiseAttention } from './attention'
import type { PartnerReason } from '../../shared/utils/partnerPortal'
import { raiseTransferBack } from './transferBack'
import { receivedFor, transfersPesewas } from './transfers'
import { auditCreditCancel, settleCreditCancel } from './corporate'
import { COMPANY_RULES } from '../../shared/utils/companyRules'
import { rulesNow } from '~~/server/utils/ruleSettings'

export const PARTNER_TIMEOUT_QUEUE = 'bookings.partner-timeouts'

type Answer = 'accept' | 'decline' | 'timeout'

/**
 * Records a partner's answer on one asked line (#38, D80). The partner's
 * owners and admins answer their own stops (#64, D168: `supplierOrganizationId`
 * and `lineId`); a host owner or admin, or a sys-admin, can record it for them;
 * the timeout job records `timeout`.
 *
 * - **Accept:** the line is accepted. When no asked line is left on a paid
 *   booking waiting for its partners, it is confirmed, and on to paid when
 *   the whole total is in.
 * - **Decline or timeout:** the whole booking is cancelled: its places go
 *   back, its other lines are cancelled, and every payment is refunded in
 *   full (`partner_declined`). Refund.processed then makes it `refunded`.
 *   A guest isn't left with half a day they didn't choose. Each refund is
 *   reserved as a pending row in the cancellation's own transaction (D343),
 *   as `cancelBooking()` does, so one the server stops before sending is
 *   still owed on record, and the payment sweep raises it.
 *
 * Answers only an asked line still waiting (409 otherwise), under a lock on
 * the booking so an answer and the timeout can't both land.
 */
export async function answerLine(code: string, product: string, answer: Answer, by?: { userId?: string, organizationId?: string, supplierOrganizationId?: string, lineId?: string, partnerReason?: PartnerReason, via?: 'whatsapp' }) {
  const db = getAdminDB()
  // Who settles a booking on credit that ends (#632, D287), read before the transaction
  const creditMode = answer === 'accept' ? null : (await rulesNow(COMPANY_RULES)).cancelCharge
  const result = await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: booking.id, organizationId: booking.organizationId }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!found || (by?.organizationId && found.organizationId !== by.organizationId)) throw new BookingError(404, 'Booking not found')
    await tx.execute(sql`select id from booking where id = ${found.id}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    const lines = await tx.select().from(bookingLine).where(eq(bookingLine.bookingId, b!.id))
    // By id when known; by product, the one still waiting first, so a product asked on two days of a trip can be answered twice (#506)
    const line = by?.lineId ? lines.find(l => l.id === by.lineId) : lines.find(l => l.productSlug === product && l.status === 'requested') ?? lines.find(l => l.productSlug === product)
    if (!line) throw new BookingError(404, 'That stop is not on this booking')
    // A partner answers only their own stops (#64, D168)
    if (by?.supplierOrganizationId && line.supplierOrganizationId !== by.supplierOrganizationId) throw new BookingError(404, 'That stop is not on this booking')
    if (line.status !== 'requested') throw new BookingError(409, `This stop was already answered (${line.status}).`)
    if (!['awaiting_payment', 'awaiting_partner'].includes(b!.status)) throw new BookingError(409, `The booking is ${b!.status}; there is nothing to answer.`)
    // Partners are asked only once the guest has paid (D80); checked again under the lock
    if (by?.supplierOrganizationId && b!.status !== 'awaiting_partner') throw new BookingError(409, 'The guest hasn\'t paid for this yet, so there is nothing to answer.')
    // No answer by the deadline is a no (D80): the partner's own answer after it is too late, even before the minute job runs
    if (by?.supplierOrganizationId && line.partnerDueAt && line.partnerDueAt.getTime() <= Date.now()) throw new BookingError(409, 'The time to answer has run out, so this counts as a no.')
    // A timeout only fires once the clock has really run out (the job may race an answer)
    if (answer === 'timeout' && (!line.partnerDueAt || line.partnerDueAt.getTime() > Date.now())) return { kind: 'none' as const, code: b!.code, lineId: line.id }

    const now = new Date()
    const answeredBy = answer === 'timeout' ? null : by?.userId ?? null
    if (answer === 'accept') {
      await tx.update(bookingLine).set({ status: 'accepted', answeredAt: now, answeredBy }).where(eq(bookingLine.id, line.id))
      const waiting = lines.some(l => l.id !== line.id && l.status === 'requested')
      if (b!.status !== 'awaiting_partner' || waiting) return { kind: 'accepted' as const, code: b!.code, steps: [] as BookingStatus[], from: b!.status, lineId: line.id }
      const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id))
      const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b!.id))
      // A booking on credit counts the bank transfers recorded on it too (#583, D254), and what went or is going back as owed again (#899, D342)
      // A split booking is paid once every share is in, each payer counted up to theirs (#690, D283)
      const full = b!.split
        ? splitPaidInFull(b!, await tx.select().from(bookingPayer).where(eq(bookingPayer.bookingId, b!.id)), payments, refunds)
        : b!.totalPesewas != null && (b!.onCreditAt ? await receivedFor(tx, b!.id) : bookingMoney(payments, refunds).paidPesewas) >= b!.totalPesewas
      const steps: BookingStatus[] = full ? ['confirmed', 'paid'] : ['confirmed']
      await tx.update(booking).set({ status: steps.at(-1)! }).where(eq(booking.id, b!.id))
      return { kind: 'accepted' as const, code: b!.code, steps, from: b!.status, lineId: line.id }
    }

    // Declined or no answer in time: the booking ends and every place goes back
    await tx.update(bookingLine).set({ status: 'declined', answeredAt: now, answeredBy, declineReason: answer === 'timeout' ? 'timeout' : 'partner', partnerReason: answer === 'decline' ? by?.partnerReason ?? null : null }).where(eq(bookingLine.id, line.id))
    await tx.update(bookingLine).set({ status: 'cancelled' })
      .where(and(eq(bookingLine.bookingId, b!.id), sql`${bookingLine.id} <> ${line.id}`, sql`${bookingLine.status} not in ('declined', 'cancelled')`))
    await releasePlaces(tx, b!.id)
    const reason = answer === 'timeout' ? 'partner_timeout' : 'partner_declined'
    await tx.update(booking).set({ status: 'cancelled', cancelReason: reason, holdExpiresAt: null }).where(eq(booking.id, b!.id))
    // On credit, a partner's no charges nothing (D80): the company's invoice is void, and its transfers are to be paid back (#632, D287)
    const settled = b!.onCreditAt && creditMode === 'invoice' ? await settleCreditCancel(tx, b!, 0, by?.userId ?? null) : null
    const payments = await tx.select().from(payment).where(eq(payment.bookingId, b!.id))
    const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, b!.id))
    const toRefund: Array<{ id: string, reference: string, prepared: PreparedRefund | null }> = []
    for (const p of payments.filter(p => paymentNet(p, refunds).refundable > 0)) {
      // One Paystack can't be asked about (no transaction id on it) is raised below; it never stops the no itself
      const canSend = p.method !== 'paystack' || !!p.paystackTransactionId
      toRefund.push({ id: p.id, reference: p.reference, prepared: canSend ? await prepareRefund(tx, p.id, { reason: 'partner_declined' }) : null })
    }
    return { kind: 'ended' as const, code: b!.code, from: b!.status, reason, toRefund, lineId: line.id, settled, transferBack: settled ? await transfersPesewas(tx, b!.id) : 0, byHand: b!.onCreditAt && !settled ? await transfersPesewas(tx, b!.id) : 0 }
  })

  if (result.kind === 'none') return { result: 'not yet due' }
  await logAuditEvent({ userId: by?.userId, category: 'booking', action: `booking.line_${answer === 'accept' ? 'accepted' : answer === 'timeout' ? 'timed_out' : 'declined'}`, targetType: 'booking', targetId: result.code, details: JSON.stringify({ product, line: result.lineId, ...(by?.supplierOrganizationId ? { by: 'partner', reason: by.partnerReason ?? null, ...(by.via ? { through: by.via } : {}) } : {}) }) })
  if (result.kind === 'accepted') {
    let from = result.from
    for (const to of result.steps) {
      await logAuditEvent({ userId: by?.userId, category: 'booking', action: `booking.${to}`, targetType: 'booking', targetId: result.code, details: JSON.stringify({ from, why: 'every partner said yes' }) })
      from = to
    }
    return { result: result.steps.length ? `booking ${result.steps.at(-1)}` : 'line accepted' }
  }
  await logAuditEvent({ userId: by?.userId, category: 'booking', action: 'booking.cancelled', targetType: 'booking', targetId: result.code, details: JSON.stringify({ from: result.from, reason: result.reason }) })
  if (result.settled) await auditCreditCancel(result.code, result.settled, by?.userId ?? null)
  if (result.transferBack > 0) await raiseTransferBack(result.code, result.transferBack)
  // After the commit: Paystack is called outside the lock. The rows say what is owed whatever happens from here (D343)
  const refunded: string[] = []
  // No clear answer (#752): it may have gone, so nothing sends it again and `sendRefund()` has raised it
  let unclear = 0
  for (const { id, reference, prepared } of result.toRefund) {
    try {
      if (!prepared) throw new Error(`${reference} has no Paystack transaction on it`)
      const r = await sendRefund(prepared, { reason: 'partner_declined' })
      refunded.push(r.reference)
    }
    catch (err) {
      if (err instanceof RefundUnclear) {
        unclear++
        continue
      }
      console.error(`[bookings] Refund after ${result.reason} on ${result.code} did not start: ${(err as Error).message}`)
      await logAuditEvent({ category: 'payment', action: 'payment.refund_not_started', targetType: 'booking', targetId: result.code, status: 'failure', details: JSON.stringify({ reason: result.reason }) })
      await raiseAttention({ kind: 'refund_not_started', key: prepared?.giftCardId ? `gift_return:${prepared.refundId}` : `refund_not_started:${id}`, bookingCode: result.code, detail: `The booking was cancelled (${result.reason}) but ${prepared?.giftCardId ? 'its refund couldn\'t be put back onto the gift card' : 'Paystack refused the refund'}: ${String((err as Error).message).slice(0, 150)}` })
    }
  }
  await raiseAttention({ kind: result.reason, key: `${result.reason}:${result.code}`, bookingCode: result.code, detail: `${ENDED[result.reason]}, so the booking was cancelled and its places given back. ${[refunded.length ? `Refund started for ${refunded.join(', ')}.` : '', unclear ? `Paystack gave no clear answer to ${unclear === 1 ? 'a refund' : `${unclear} refunds`}: look for it in Paystack.` : ''].filter(Boolean).join(' ') || (result.transferBack > 0 || result.byHand > 0 || result.toRefund.length ? '' : 'Nothing had been paid.')}${result.transferBack > 0 ? ` GH₵${(result.transferBack / 100).toFixed(2)} of the company's bank transfers is to be paid back.` : ''}${result.byHand > 0 ? byHandWords(result.byHand) : ''}` })
  return { result: `booking cancelled (${result.reason})${refunded.length ? `; refund started for ${refunded.join(', ')}` : ''}`, ...(unclear && !by?.supplierOrganizationId ? { refundsUnclear: unclear } : {}) }
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** Gives a booking's places back: live holds let go, booked places freed, slots locked in id order */
export async function releasePlaces(tx: Tx, bookingId: string) {
  const holds = (await tx.execute(sql`
    select id, slot_id, quantity, status from hold where booking_id = ${bookingId}::uuid and status in ('active', 'converted')
  `)).rows as Array<{ id: string, slot_id: string, quantity: number, status: string }>
  if (!holds.length) return
  const ids = [...new Set(holds.map(h => h.slot_id))].sort()
  await tx.execute(sql`select id from slot where id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)}) order by id for update`)
  for (const h of holds) {
    if (h.status === 'converted') await tx.execute(sql`update slot set booked = greatest(0, booked - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
    else await tx.execute(sql`update slot set held = greatest(0, held - ${h.quantity}), updated_at = now() where id = ${h.slot_id}::uuid`)
    await tx.execute(sql`update hold set status = 'released', updated_at = now() where id = ${h.id}::uuid`)
  }
}

/** Lines whose partner didn't answer in time, on bookings waiting for their partners */
export async function sweepPartnerTimeouts() {
  const rows = (await getAdminDB().execute(sql`
    select l.id, b.code, l.product_slug from booking_line l join booking b on b.id = l.booking_id
    where l.status = 'requested' and l.partner_due_at <= now() and b.status = 'awaiting_partner'
    order by l.partner_due_at limit 50
  `)).rows as Array<{ id: string, code: string, product_slug: string }>
  const done: string[] = []
  for (const r of rows) {
    try {
      // By the line's id: a product asked on two days of a trip has two lines (#506)
      const out = await answerLine(r.code, r.product_slug, 'timeout', { lineId: r.id })
      done.push(`${r.code}: ${out.result}`)
    }
    catch (err) {
      if (!(err instanceof BookingError)) throw err
    }
  }
  return done
}

/**
 * Bookings a partner's no, or no answer, ended that nobody was told about
 * (#847, D368): `answerLine()` raises its item last, so a stop while the
 * refunds went out lost it, and with it the only word of a company's
 * transfers Finance pays back by hand. Called by the payment sweep.
 */
export async function raiseUntoldEndings(): Promise<number> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select b.id, b.code, b.cancel_reason as reason, (b.on_credit_at is not null and b.cancel_charge_pesewas is null) as by_hand from booking b
    where b.cancel_reason in ('partner_declined', 'partner_timeout') and b.cancelled_at < now() - interval '10 minutes' and b.cancelled_at > now() - interval '30 days'
      and not exists (select 1 from money_attention a where a.dedupe_key = b.cancel_reason || ':' || b.code)
    order by b.cancelled_at limit 50`)).rows as Array<{ id: string, code: string, reason: 'partner_declined' | 'partner_timeout', by_hand: boolean }>
  for (const r of rows) {
    const byHand = r.by_hand ? await transfersPesewas(db, r.id) : 0
    await raiseAttention({ kind: r.reason, key: `${r.reason}:${r.code}`, bookingCode: r.code, detail: `${ENDED[r.reason]}, so the booking was cancelled and its places given back. The server stopped before saying so: the booking shows what is on its way back.${byHand > 0 ? byHandWords(byHand) : ''}` })
  }
  return rows.length
}

const ENDED = { partner_timeout: 'The partner didn\'t answer by the deadline', partner_declined: 'The partner said no' }
const byHandWords = (pesewas: number) => ` GH₵${(pesewas / 100).toFixed(2)} had come by bank transfer: Finance pays it back by hand (System → Bookings).`
