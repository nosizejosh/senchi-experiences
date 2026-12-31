import { and, eq, sql } from 'drizzle-orm'
import { booking, moneyAttention } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { raiseAttention } from './attention'
import { receivedFor, transfersPesewas } from './transfers'
import { transfersToPayBack } from '../../shared/utils/credit'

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

/**
 * Company transfers owed back that nobody was told about (#847, D368): the
 * alerts above are raised after the change that owes them is saved, so a stop
 * in between lost them. Ten minutes on, a booking on credit that owes some by
 * bank and has no item, or only one resolved before the last change to its
 * transfers or its orders, gets one; a standing stay's open item is kept to
 * what is owed now. Not one Finance settles by hand: the app doesn't know
 * what it owes. Called by the payment sweep.
 */
export async function raiseTransfersOwed(): Promise<number> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select b.id, b.code from booking b
    where b.on_credit_at is not null and b.updated_at < now() - interval '10 minutes'
      and exists (select 1 from bank_transfer t where t.booking_id = b.id and t.status = 'received' and t.direction = 'in')
      and (b.cancel_charge_pesewas is not null or b.status in ('confirmed', 'balance_due', 'paid', 'completed'))
      and not exists (select 1 from money_attention a where a.dedupe_key = (case when b.cancel_charge_pesewas is null then ${overKey('')}::text else ${key('')}::text end) || b.code
        and ((a.status = 'open' and b.cancel_charge_pesewas is not null)
          or a.resolved_at >= greatest(b.cancelled_at, (select max(greatest(t.recorded_at, t.reversed_at)) from bank_transfer t where t.booking_id = b.id), (select max(i.status_at) from stay_order_item i where i.booking_id = b.id and i.status = 'cant'))))
    order by b.updated_at desc limit 200`)).rows as Array<{ id: string, code: string }>
  let raised = 0
  for (const r of rows) {
    const [b] = await db.select().from(booking).where(eq(booking.id, r.id)).limit(1)
    if (!b) continue
    if (b.cancelChargePesewas == null) {
      const over = await overPaid(b)
      if (over <= 0 || await db.$count(moneyAttention, and(eq(moneyAttention.dedupeKey, overKey(b.code)), eq(moneyAttention.status, 'open'), eq(moneyAttention.amountPesewas, over)))) continue
      if (await settleStayOver(b.code)) raised++
      continue
    }
    const transfers = await transfersPesewas(db, b.id)
    const back = transfersToPayBack({ chargePesewas: b.cancelChargePesewas, paystackPesewas: await receivedFor(db, b.id) - transfers, transfersPesewas: transfers })
    if (back <= 0) continue
    await raiseTransferBack(b.code, back)
    raised++
  }
  return raised
}
