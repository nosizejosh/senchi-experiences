import { and, eq, sql } from 'drizzle-orm'
import { booking, corporateAccount, invoice } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import type { ActivityOutcome } from '../../../activity/shared/utils/activity'
import { resendInstance } from '~~/server/utils/drivers'
import { sendStatus } from '~~/server/utils/outbox'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { textPdf } from '~~/server/utils/simplePdf'
import { receiptSettings } from '../../shared/utils/receipt'
import { REMINDER_RULES } from '../../shared/utils/reminderRules'
import { companyReminderDue, companyReminderEmail, type CompanyReminderKind, type CompanyReminderState, type NotSentWhy } from '../../shared/utils/companyReminder'
import { owedInAll } from '../../shared/utils/credit'
import { invoiceDocument } from './corporate'

export const COMPANY_REMINDER_QUEUE = 'companies.remind'

/** One that was refused, or waits for something to be put right, is tried again after this long */
const RETRY_MS = 60 * 60_000
/** Nothing to ask for: ended, paid, or a partner hasn't said yes yet */
const NOT_ASKED = ['cancelled', 'refunded', 'expired', 'paid', 'awaiting_partner']

/**
 * Every minute from the hour System → Reminders sets (08:00 by default):
 * a company with a booking on credit is emailed its invoice again before
 * the due day and after it (7 days and 1 day by default), once each, while
 * money is left (#633, D286). Through the outbox (D88): held unless messages are live or
 * the address is allowed. Each is claimed in `booking.credit_reminders`
 * under the booking's row before anything is sent, so two servers send one,
 * and one left `sending` by a crash, or by an email service that gave no
 * clear answer, is never sent again: a missed reminder
 * is better than two. Audited with the invoice and the result, never the
 * address; log lines carry booking codes only.
 */
export async function remindCompanies(now = new Date()): Promise<string[]> {
  const rules = await rulesNow(REMINDER_RULES)
  if (now.getUTCHours() * 60 + now.getUTCMinutes() < rules.companyFrom) return []
  const today = now.toISOString().slice(0, 10)
  const db = getAdminDB()
  const rows = await db.select({ id: booking.id, code: booking.code, dueOn: booking.creditDueOn, onCreditAt: booking.onCreditAt, reminders: booking.creditReminders }).from(booking)
    .where(sql`${booking.onCreditAt} is not null and (${booking.status} not in (${sql.join(NOT_ASKED.map(s => sql`${s}`), sql`, `)}) or ${chargeOpen})
      and ${booking.creditDueOn} between ${today}::date - ${rules.companyAfterDays + rules.companyCatchUpDays}::int and ${today}::date + ${rules.companyBeforeDays}::int`).limit(500)
  const out: string[] = []
  for (const b of rows) {
    const kind = companyReminderDue({ dueOn: b.dueOn!, onCreditOn: b.onCreditAt!.toISOString().slice(0, 10) }, today, rules)
    if (!kind || !mayTry(b.reminders?.[kind], now)) continue
    const line = await remindOne(b.id, kind, now).catch(err => `skipped: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    if (line) out.push(`${b.code} ${kind}: ${line}`)
  }
  return out
}

/** A cancelled booking's charge is asked for like any booking on credit (#632, D287) */
const chargeOpen = sql`(${booking.status} = 'cancelled' and ${booking.cancelChargePesewas} > 0)`
/** An error that says the email was refused: with a status. None (the connection dropped) may mean it went */
const refused = (e: unknown) => typeof (e as { statusCode?: unknown }).statusCode === 'number'

const mayTry = (s: CompanyReminderState | undefined, now: Date) => !s || ((s.status === 'failed' || s.status === 'not_sent') && now.getTime() - Date.parse(s.at) >= RETRY_MS)

async function remindOne(bookingId: string, kind: CompanyReminderKind, now: Date): Promise<string | null> {
  const db = getAdminDB()
  const s = receiptSettings()
  const mark = (state: CompanyReminderState) => sql`coalesce(${booking.creditReminders}, '{}'::jsonb) || ${JSON.stringify({ [kind]: state })}::jsonb`
  // Claimed under the booking's lock, which a payment, a transfer and a cancellation take too: what is read here is true when it is claimed
  const claim = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = ${bookingId}::uuid for update`)
    const [b] = await tx.select().from(booking).where(eq(booking.id, bookingId)).limit(1)
    const before = b?.creditReminders?.[kind]
    if (!b?.onCreditAt || !b.creditDueOn || (NOT_ASKED.includes(b.status) && !(b.status === 'cancelled' && b.cancelChargePesewas)) || !mayTry(before, now)) return null
    const [i] = await tx.select({ number: invoice.number, totalPesewas: invoice.totalPesewas, content: invoice.content }).from(invoice).where(and(eq(invoice.bookingId, b.id), eq(invoice.status, 'issued'))).limit(1)
    const [a] = await tx.select({ billingEmail: corporateAccount.billingEmail }).from(corporateAccount).where(eq(corporateAccount.id, b.corporateAccountId!)).limit(1)
    const why: NotSentWhy | null = s.missing.length ? 'not_configured' : !a?.billingEmail ? 'no_billing_email' : !i ? 'no_invoice' : i.totalPesewas !== owedInAll(b) ? 'out_of_date' : null
    if (why) {
      await tx.update(booking).set({ creditReminders: mark({ status: 'not_sent', at: now.toISOString(), why, ...(i ? { invoice: i.number } : {}) }) as never }).where(eq(booking.id, b.id))
      return { code: b.code, why, first: before?.status !== 'not_sent' || before.why !== why }
    }
    await tx.update(booking).set({ creditReminders: mark({ status: 'sending', at: now.toISOString(), invoice: i!.number }) as never }).where(eq(booking.id, b.id))
    return { code: b.code, orgId: b.organizationId, to: a!.billingEmail!, invoice: i!, dueOn: b.creditDueOn, why: null, first: before?.status !== 'failed' }
  })
  if (!claim) return null
  const audit = (details: Record<string, unknown>, status: ActivityOutcome = 'success') => trace({ action: 'invoice.reminded', subject: { type: 'booking', id: claim.code }, outcome: status, facts: { when: kind, ...details } })
  if (claim.why) {
    // Said once for each reason, not every hour
    if (claim.first) await audit({ result: 'not_sent', why: claim.why }, 'failure')
    return claim.first ? `not sent (${claim.why})` : null
  }

  const { invoice: i, dueOn } = claim as { invoice: { number: string, content: { buyer: { name: string }, seller: { name: string }, booking: { occasion: string, date: string }, cancellation?: true } }, dueOn: string }
  let result: 'sent' | 'held' | 'failed' | 'not_sent' | 'paid' | 'unclear'
  let asked = false
  try {
    const doc = await invoiceDocument({ orgId: claim.orgId!, number: i.number }, s.base)
    // Paid or voided since the claim: nothing to ask for
    if (doc.status !== 'issued' || doc.leftPesewas <= 0) result = 'paid'
    else {
      const mail = companyReminderEmail({ kind, number: i.number, company: i.content.buyer.name, seller: i.content.seller.name, brand: s.brand, code: claim.code, occasion: i.content.booking.occasion, date: i.content.booking.date, leftPesewas: doc.leftPesewas, dueOn, link: doc.link, cancellation: !!i.content.cancellation })
      const pdf = textPdf({ title: `Invoice ${i.number}`, lines: doc.lines, footer: doc.footer })
      asked = true
      const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to: claim.to!, subject: mail.subject, text: mail.text, attachments: [{ filename: `Invoice ${i.number}.pdf`, content: pdf }] }, { idempotencyKey: `credit-reminder-${bookingId}-${kind}` })
      result = res.error ? ((res.error as { name?: string }).name === 'missing_api_key' ? 'not_sent' : refused(res.error) ? 'failed' : 'unclear') : sendStatus(res) === 'held' ? 'held' : 'sent'
    }
  }
  catch {
    result = asked ? 'unclear' : 'failed'
  }
  // Nothing was owed: the claim comes off, so a transfer reversed within the days still gets its reminder
  if (result === 'paid') {
    await db.update(booking).set({ creditReminders: sql`${booking.creditReminders} - ${kind}::text` as never }).where(eq(booking.id, bookingId))
    return null
  }
  // No clear answer: the claim stays `sending`, so it is never sent twice
  await db.update(booking).set({ creditReminders: mark({ status: result === 'unclear' ? 'sending' : result, at: now.toISOString(), invoice: i.number, ...(result === 'not_sent' ? { why: 'not_configured' as const } : {}) }) as never }).where(eq(booking.id, bookingId))
  // One refused again and again is said once
  if (result !== 'failed' || claim.first) await audit({ invoice: i.number, result }, result === 'failed' || result === 'not_sent' || result === 'unclear' ? 'failure' : result === 'held' ? 'held' : 'success')
  return result
}
