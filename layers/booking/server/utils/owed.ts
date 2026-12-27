import { inArray } from 'drizzle-orm'
import { bookingPayer, payment, paymentRefund, type booking } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { whatIsLeft, type Left } from '../../shared/utils/owed'
import { changesGaveBack, changesOwedBack } from './changesOwedBack'
import { receivedFor } from './transfers'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
type Row = Pick<typeof booking.$inferSelect, 'id' | 'status' | 'totalPesewas' | 'inStayPesewas' | 'split' | 'onCreditAt' | 'cancelChargePesewas'>

/**
 * What each booking has left to pay (#918, D391), by id: `whatIsLeft()` with
 * the money read from the database. The payments and refunds are read once for
 * all of them; pass only the bookings whose balance is shown.
 */
export async function leftForMany(db: Db | Tx, bookings: Row[]): Promise<Map<string, Left>> {
  const out = new Map<string, Left>()
  if (!bookings.length) return out
  const ids = bookings.map(b => b.id)
  const shared = bookings.filter(b => b.split).map(b => b.id)
  const payments = await db.select().from(payment).where(inArray(payment.bookingId, ids))
  const refunds = await db.select().from(paymentRefund).where(inArray(paymentRefund.bookingId, ids))
  const payers = shared.length ? await db.select().from(bookingPayer).where(inArray(bookingPayer.bookingId, shared)) : []
  for (const b of bookings) {
    const mine = { payments: payments.filter(p => p.bookingId === b.id), refunds: refunds.filter(r => r.bookingId === b.id) }
    out.set(b.id, whatIsLeft(b, b.onCreditAt
      ? { ...mine, receivedPesewas: await receivedFor(db, b.id) }
      : b.split
        ? { payments: mine.payments, refunds: [...mine.refunds, ...await changesOwedBack(db, b.id)], payers: payers.filter(p => p.bookingId === b.id) }
        : { ...mine, changesBackPesewas: await changesGaveBack(db, b.id) }))
  }
  return out
}

/** The same for one booking */
export const leftFor = async (db: Db | Tx, b: Row): Promise<Left> => (await leftForMany(db, [b])).get(b.id)!
