import { sql } from 'drizzle-orm'
import { paymentReconciliation } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { listTransactions, verifyTransaction } from '../../../payments/server/utils/paystack'
import { compareDay } from '../../shared/utils/reconcile'
import { settleCharge } from './settleCharge'
import { settleGiftPurchase } from './giftCards'
import { raiseAttention } from './attention'

export const RECONCILE_QUEUE = 'payments.reconcile'

/** Yesterday in Accra (GMT all year) */
export const yesterday = (now = Date.now()) => new Date(now - 86_400_000).toISOString().slice(0, 10)

/**
 * Checks one day's Paystack transactions against our payments (#312, D82)
 * and keeps the result, one row a day. A payment Paystack says succeeded
 * but that is still open here (its notice never arrived) is verified again
 * and applied with `settleCharge()`, like a notice. Everything else that
 * disagrees is listed for a person; nothing else is changed.
 */
export async function reconcileDay(day: string, ranBy: 'schedule' | 'admin' = 'schedule') {
  const db = getAdminDB()
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  const startedAt = new Date()
  const save = async (row: Partial<typeof paymentReconciliation.$inferInsert>) => {
    const values = { day, ranBy, startedAt, finishedAt: new Date(), status: 'ok', ...row } as typeof paymentReconciliation.$inferInsert
    await db.insert(paymentReconciliation).values(values).onConflictDoUpdate({ target: paymentReconciliation.day, set: { ...values, id: undefined } })
  }
  try {
    if (!secretKey) throw new Error('Paystack is not configured')
    const theirs = await listTransactions(`${day}T00:00:00.000Z`, `${day}T23:59:59.999Z`, secretKey)
    // Gift card purchases (#62, D170) aren't booking payments: a paid one whose card is still pending is applied here
    for (const t of theirs.filter(x => x.reference.startsWith('GC-') && x.status === 'success')) {
      const v = await verifyTransaction(t.reference, secretKey)
      if (v.status === 'success') await settleGiftPurchase(t.reference, v)
    }
    const refs = theirs.filter(t => !t.reference.startsWith('GC-')).map(t => t.reference)
    const listed = refs.length ? sql`reference in (${sql.join(refs.map(r => sql`${r}`), sql`, `)})` : sql`false`
    const ours = (await db.execute(sql`
      select reference, amount_pesewas, currency, status, (paid_at >= ${day}::date and paid_at < ${day}::date + 1) as paid_on_day
      from payment
      where method = 'paystack' and (${listed} or (status = 'success' and paid_at >= ${day}::date and paid_at < ${day}::date + 1))
    `)).rows as Array<{ reference: string, amount_pesewas: number, currency: string, status: string, paid_on_day: boolean | null }>
    const r = compareDay(
      theirs.filter(t => !t.reference.startsWith('GC-')).map(t => ({ reference: t.reference, amount: t.amount, currency: t.currency, status: t.status })),
      ours.map(p => ({ reference: p.reference, amountPesewas: p.amount_pesewas, currency: p.currency, status: p.status, paidOnDay: !!p.paid_on_day }))
    )
    let settled = 0
    for (const ref of r.toSettle) {
      const v = await verifyTransaction(ref, secretKey)
      if (v.status !== 'success') continue
      const note = await settleCharge(ref, v)
      if (note !== 'not ours') settled++
      const f = r.findings.find(x => x.reference === ref && x.kind === 'missed_notice')
      if (f) f.note = `${f.note}; applied by the check: ${note}`
    }
    await save({ status: r.findings.length ? 'problems' : 'ok', transactions: theirs.length, matched: r.matched, settled, other: r.other, problems: r.findings })
    if (r.findings.length) {
      await logAuditEvent({ category: 'payment', action: 'payment.reconciliation_problems', targetType: 'reconciliation', targetId: day, status: 'failure', details: JSON.stringify({ problems: r.findings.map(f => `${f.kind} ${f.reference}`) }) })
      for (const f of r.findings) {
        await raiseAttention({ kind: 'reconciliation_problem', key: `reconcile:${day}:${f.kind}:${f.reference}`, reference: f.reference, bookingCode: f.reference.replace(/(?:-P\d+)?-\d+$/, ''), amountPesewas: f.theirs?.amountPesewas ?? f.ours?.amountPesewas ?? null, detail: `${day}, ${f.kind}: ${f.note}.` })
      }
    }
    return { day, status: r.findings.length ? 'problems' : 'ok', transactions: theirs.length, matched: r.matched, settled, other: r.other, problems: r.findings }
  }
  catch (err) {
    // Paystack's own message when it answered; a plain sentence when it couldn't be reached
    const e = err as { data?: { message?: string }, message?: string }
    const error = (e.data?.message ? `Paystack said: ${e.data.message}` : /fetch failed|no response|ECONNREFUSED|ETIMEDOUT/i.test(String(e.message)) ? 'Paystack couldn\'t be reached' : String(e.message)).slice(0, 300)
    await save({ status: 'failed', error })
    await logAuditEvent({ category: 'payment', action: 'payment.reconciliation_failed', targetType: 'reconciliation', targetId: day, status: 'failure', details: JSON.stringify({ error }) })
    await raiseAttention({ kind: 'reconciliation_failed', key: `reconcile_failed:${day}`, detail: `${day}: ${error}` })
    return { day, status: 'failed', error, transactions: 0, matched: 0, settled: 0, other: 0, problems: [] }
  }
}
