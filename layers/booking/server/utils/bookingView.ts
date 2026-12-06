import { asc, eq } from 'drizzle-orm'
import { booking, bookingLine, payment, paymentRefund } from '~~/server/database/schema'
import { bookingMoney, paymentNet } from '../../shared/utils/payments'
import { getAdminDB } from '~~/server/utils/db-admin'

/**
 * What the guest's booking page and the submit response show (#35). Amounts,
 * terms and status only: no contact details (the guest typed them), no net
 * rates, no partner contacts.
 */
export async function bookingView(id: string) {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(eq(booking.id, id)).limit(1)
  if (!b) return null
  const [lines, payments, refunds] = await Promise.all([
    db.select().from(bookingLine).where(eq(bookingLine.bookingId, id)).orderBy(asc(bookingLine.sortOrder)),
    db.select().from(payment).where(eq(payment.bookingId, id)).orderBy(asc(payment.createdAt)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, id))
  ])
  const money = bookingMoney(payments, refunds)
  return {
    code: b.code,
    status: b.status,
    theme: b.themeSlug,
    date: b.onDate,
    nights: b.nights,
    guests: b.guests,
    currency: b.currency,
    totalPesewas: b.totalPesewas,
    depositPesewas: b.depositPesewas,
    balancePesewas: b.balancePesewas,
    balanceDueDate: b.balanceDueDate,
    /** Pay before this, or the held places are let go */
    holdExpiresAt: b.status === 'awaiting_payment' ? b.holdExpiresAt : null,
    policy: b.policy ? { name: b.policy.name, depositPercent: b.policy.depositPercent, balanceDaysBefore: b.policy.balanceDaysBefore, refundTiers: b.policy.refundTiers, summary: b.policy.wording?.summary ?? null } : null,
    lines: lines.map(l => ({
      product: l.productSlug,
      label: l.label,
      day: l.day,
      date: l.onDate,
      startTime: l.startTime || null,
      units: l.units,
      unitLabel: l.unitLabel,
      unitPricePesewas: l.unitPricePesewas,
      amountPesewas: l.amountPesewas,
      bookingMode: l.bookingMode,
      status: l.status
    })),
    /** Paid, refunded and kept, summed over the booking's payments (#104) */
    ...money,
    /** Each charge attempt with its own reference; no payer contact */
    payments: payments.map(p => ({
      reference: p.reference,
      purpose: p.purpose,
      amountPesewas: p.amountPesewas,
      status: p.status,
      paidAt: p.paidAt,
      refundedPesewas: paymentNet(p, refunds).refunded
    })),
    createdAt: b.createdAt
  }
}
export type BookingView = NonNullable<Awaited<ReturnType<typeof bookingView>>>
