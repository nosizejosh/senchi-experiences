import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { returnCardPayments } from './giftCards'

export const HOLD_SWEEP_QUEUE = 'bookings.holds'

/**
 * Tidies up after holds run out (#35). Correctness never waits on this: a
 * hold stops counting the moment `expires_at` passes, because free space is
 * worked out from unexpired holds. This marks those holds expired, gives
 * the slot's `held` count back, and moves bookings still awaiting payment
 * past their deadline, and quotes past their last day (#39), to `expired`.
 * A payment that arrives later is handled as a late payment (TRD).
 */
export async function sweepExpiredHolds() {
  const db = getAdminDB()
  const result = await db.transaction(async (tx) => {
    const expired = (await tx.execute(sql`
      with gone as (
        update hold set status = 'expired', updated_at = now()
        where status = 'active' and expires_at <= now()
        returning slot_id, quantity
      ), per_slot as (
        select slot_id, sum(quantity)::int as q from gone group by slot_id
      )
      update slot s set held = greatest(0, s.held - p.q), updated_at = now()
      from per_slot p where s.id = p.slot_id
      returning s.id
    `)).rows.length
    const bookings = (await tx.execute(sql`
      update booking set status = 'expired', updated_at = now()
      where status = 'awaiting_payment' and hold_expires_at <= now()
      returning code
    `)).rows as Array<{ code: string }>
    // A quote not paid by its last day (Accra is GMT, so the database's date is Accra's) (#39), or a split
    // quote whose shares weren't all in by the split's deadline (#534, D221): refundEndedSplits() then refunds them
    const quotes = (await tx.execute(sql`
      update booking set status = 'expired', updated_at = now()
      where status = 'quoted' and (quote_valid_until < current_date or (split is not null and hold_expires_at <= now()))
      returning code, split is not null as split
    `)).rows as Array<{ code: string, split: boolean }>
    return { slots: expired, codes: bookings.map(b => b.code), quotes: quotes.map(q => ({ code: q.code, split: q.split })) }
  })
  for (const code of result.codes) {
    await logAuditEvent({ category: 'booking', action: 'booking.expired', targetType: 'booking', targetId: code, details: JSON.stringify({ from: 'awaiting_payment', reason: 'holds ran out before payment' }) })
  }
  for (const q of result.quotes) {
    await logAuditEvent({ category: 'booking', action: 'booking.expired', targetType: 'booking', targetId: q.code, details: JSON.stringify({ from: 'quoted', reason: q.split ? 'the group\'s shares weren\'t all in by the split\'s deadline' : 'the quote ran out unpaid' }) })
  }
  // A gift card that paid part of a deposit gets its money back once the booking ended unpaid (#62, D170)
  await returnCardPayments()
  return { slots: result.slots, bookings: result.codes.length + result.quotes.length }
}
