import { eq, sql } from 'drizzle-orm'
import { giftCard, giftCardEntry } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { extendedUntil } from '../../shared/utils/codes'
import type { PreparedRefund } from './refundPayment'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
type Card = typeof giftCard.$inferSelect

/** Ghana's date (GMT all year) */
export const ghanaToday = (now = new Date()) => now.toISOString().slice(0, 10)

/** Locks a card's row for the rest of `tx` and reads it */
export async function lockCard(tx: Tx, where: { id?: string, code?: string }): Promise<Card | null> {
  const found = where.id
    ? (await tx.execute(sql`select id from gift_card where id = ${where.id}::uuid for update`)).rows
    : (await tx.execute(sql`select id from gift_card where code = ${where.code ?? ''} for update`)).rows
  const id = (found[0] as { id?: string } | undefined)?.id
  if (!id) return null
  const [card] = await tx.select().from(giftCard).where(eq(giftCard.id, id)).limit(1)
  return card ?? null
}

/**
 * Moves a card's balance and writes its entry, inside `tx` with the card
 * locked (D170). The database refuses a balance below 0 or above the
 * card's amount, so a mistake here can't make money.
 */
export async function moveBalance(tx: Tx, card: Card, e: { kind: 'issue' | 'spend' | 'refund_back' | 'buyer_refund', amountPesewas: number, bookingCode?: string, paymentId?: string, refundId?: string, reason?: string, byUser?: string | null, set?: Partial<typeof giftCard.$inferInsert> }) {
  const balance = card.balancePesewas + e.amountPesewas
  await tx.update(giftCard).set({ balancePesewas: balance, ...(e.set ?? {}) }).where(eq(giftCard.id, card.id))
  await tx.insert(giftCardEntry).values({
    giftCardId: card.id,
    kind: e.kind,
    amountPesewas: e.amountPesewas,
    balanceAfterPesewas: balance,
    bookingCode: e.bookingCode ?? null,
    paymentId: e.paymentId ?? null,
    refundId: e.refundId ?? null,
    reason: e.reason ?? null,
    byUser: e.byUser ?? null
  })
  return balance
}

/**
 * A booking refund of a gift card payment goes back onto the card, never to
 * cash, and the card's use-by date moves to at least its copied
 * `extend_days` from today (D170). Once per refund row (`refund_id` is
 * unique on the entries), so a retry credits nothing twice.
 */
export async function creditCardForRefund(prepared: PreparedRefund, opts: { reason: string, userId?: string }) {
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    const card = await lockCard(tx, { id: prepared.giftCardId! })
    if (!card) throw new Error('The gift card for this payment is missing')
    const [done] = await tx.select({ balance: giftCardEntry.balanceAfterPesewas }).from(giftCardEntry).where(eq(giftCardEntry.refundId, prepared.refundId)).limit(1)
    if (done) return { balancePesewas: card.balancePesewas, last4: card.codeLast4 }
    const validUntil = extendedUntil(card.validUntil, ghanaToday(), card.extendDays)
    const balance = await moveBalance(tx, card, { kind: 'refund_back', amountPesewas: prepared.amount, paymentId: undefined, refundId: prepared.refundId, reason: opts.reason, byUser: opts.userId ?? null, set: { validUntil } })
    return { balancePesewas: balance, last4: card.codeLast4 }
  })
  await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'gift_card.refund_back', targetType: 'gift_card', targetId: `****${out.last4}`, details: JSON.stringify({ reference: prepared.reference, amountPesewas: prepared.amount, reason: opts.reason }) })
  return out
}
