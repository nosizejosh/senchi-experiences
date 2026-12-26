import { and, eq } from 'drizzle-orm'
import { booking, moneyAttention } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { raiseAttention } from './attention'
import { receivedFor, transfersPesewas } from './transfers'

const key = (code: string) => `transfer_back:${code}`

/**
 * A company's bank transfer is to be paid back (#632, D287): only a person
 * can send it, so it joins what needs Josh (System → Payments, and an email,
 * D83), whoever or whatever cancelled the booking. Raised again if it was
 * cleared and is owed once more. The code and the amount, never the company.
 */
export async function raiseTransferBack(code: string, amountPesewas: number) {
  await getAdminDB().delete(moneyAttention).where(and(eq(moneyAttention.dedupeKey, key(code)), eq(moneyAttention.status, 'resolved')))
  await raiseAttention({ kind: 'refund_not_started', key: key(code), bookingCode: code, amountPesewas, detail: `The booking was cancelled and GH₵${(amountPesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of the company's bank transfers is to be paid back. Send it from the account, then record it on the booking's Company card.` })
}

/** It has all gone back: nothing to do any more */
export async function clearTransferBack(code: string) {
  await getAdminDB().update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.dedupeKey, key(code)), eq(moneyAttention.status, 'open')))
}

const overKey = (code: string) => `in_stay_credit_over:${code}`

/** What a company has paid by bank above what its stay on credit now costs, while the booking stands: what is in, less the total, up to what came by bank (#723, D336) */
export async function overPaid(b: Pick<typeof booking.$inferSelect, 'id' | 'onCreditAt' | 'status' | 'totalPesewas'>): Promise<number> {
  if (!b.onCreditAt || b.totalPesewas == null || !['confirmed', 'balance_due', 'paid', 'completed'].includes(b.status)) return 0
  const db = getAdminDB()
  return Math.max(0, Math.min(await transfersPesewas(db, b.id), await receivedFor(db, b.id) - b.totalPesewas))
}

/**
 * Keeps one alert a booking in step with that (#723, D336), after an order
 * joins the bill or comes off it, a weather change makes the stay cheaper
 * (#846, D360), and once it is paid back: raised, its
 * amount changed, or cleared, so nobody pays back money a later order used.
 * False when an alert was due and isn't on record (`raiseAttention()` never
 * throws), so a job can look again.
 */
export async function settleStayOver(code: string): Promise<boolean> {
  const db = getAdminDB()
  const [b] = await db.select().from(booking).where(eq(booking.code, code)).limit(1)
  const over = b ? await overPaid(b) : 0
  const [had] = await db.select({ id: moneyAttention.id, status: moneyAttention.status, amount: moneyAttention.amountPesewas }).from(moneyAttention).where(eq(moneyAttention.dedupeKey, overKey(code))).limit(1)
  if (had?.status === 'open' && had.amount === over) return true
  if (!over) {
    if (had?.status === 'open') await db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(eq(moneyAttention.id, had.id))
    return true
  }
  if (had) await db.delete(moneyAttention).where(eq(moneyAttention.id, had.id))
  await raiseAttention({ kind: 'refund_not_started', key: overKey(code), bookingCode: code, amountPesewas: over, detail: 'This stay now costs less than what has come in for it, part of it by bank: something the guest ordered came off it, or a weather change made it cheaper. Pay this back to the company by bank, then record it on the booking\'s Company card. If the guest orders again, this alert goes down by itself.' })
  return await getAdminDB().$count(moneyAttention, and(eq(moneyAttention.dedupeKey, overKey(code)), eq(moneyAttention.status, 'open'))) > 0
}
