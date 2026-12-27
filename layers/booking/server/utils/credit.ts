import { and, desc, eq, sql } from 'drizzle-orm'
import { bankTransfer, booking, bookingLine, corporateAccount, invoice, payment, paymentRefund } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { bookingMoney } from '../../shared/utils/payments'
import { startPartnerClocks } from './partnerClock'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { PARTNER_ANSWER_RULES } from '../../shared/utils/partnerAnswerRules'
import { byHandEnded, byHandRoom, creditDueOn, creditLeft, creditProblems, creditRefusal, owedInAll, paybackRefusal, transferRefusal, transfersToPayBack, type CreditTerms } from '../../shared/utils/credit'
import { CorporateError } from './corporate'
import { takePlaces } from './settleCharge'
import { clearTransferBack, raiseTransferBack, settleStayOver } from './transferBack'
import { transfersPesewas } from './transfers'
import { auditSharesOff, chargeSharesOf, clearShares } from './chargeShares'
import { lockList } from './payoutList'
import { changesUnsent, unsentSql } from './changesOwedBack'
import { COMPANY_RULES } from '../../shared/utils/companyRules'
import { REMINDER_RULES } from '../../shared/utils/reminderRules'
import { companyReminderDue, companyReminderWords } from '../../shared/utils/companyReminder'

/**
 * Credit terms (#583, D254): 82Brands grants a company credit; staff confirm
 * a whole booking on credit against its invoice; a sys-admin records each
 * bank transfer. Who may call each is checked by its route first. A one-way
 * door (money owed with no money in): every step runs under the booking's
 * lock (and the company's, where credit is used) and is audited with
 * amounts, never a person's details.
 */

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const ENDED = ['cancelled', 'refunded', 'expired']
const today = () => new Date().toISOString().slice(0, 10)

/** 404 unless the thing is the host's own, checked before who may act, so another host's booking, company or transfer is never told apart from one that doesn't exist */
export async function mustBeHosts(orgId: string, what: { booking: string } | { account: string } | { transfer: string }) {
  const q = 'booking' in what
    ? sql`select 1 from booking where code = ${what.booking} and organization_id = ${orgId}::uuid`
    : 'account' in what
      ? sql`select 1 from corporate_account where id = ${what.account}::uuid and organization_id = ${orgId}::uuid`
      : sql`select 1 from bank_transfer where id = ${what.transfer}::uuid and organization_id = ${orgId}::uuid`
  if (!(await getAdminDB().execute(q)).rows.length) throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/** Ended on credit and settled outside the app (#801, D369) */
const settledByHand = (b: typeof booking.$inferSelect) => byHandEnded({ onCredit: !!b.onCreditAt, status: b.status, chargePesewas: b.cancelChargePesewas })

/** What a booking has received: Paystack payments less refunds, plus bank transfers */
async function gotFor(db: Db | Tx, bookingId: string) {
  const [payments, refunds] = await Promise.all([
    db.select().from(payment).where(eq(payment.bookingId, bookingId)),
    db.select().from(paymentRefund).where(eq(paymentRefund.bookingId, bookingId))
  ])
  // Refunds on their way have left the booking already
  const m = bookingMoney(payments, refunds)
  // …and so has what a cheaper weather change owes back, before anyone has sent it (#925)
  return { paystack: m.netPesewas - m.refundPendingPesewas - await changesUnsent(db, bookingId), transfers: await transfersPesewas(db, bookingId), anyPaid: payments.some(p => p.status === 'success') }
}

/**
 * What a company's bookings on credit still owe, and whether one is overdue
 * (past its day with money left). Bookings that ended owe nothing, except a
 * cancellation charge the app invoiced (#632, D287). Money on its way back,
 * or held to be sent back, has left the booking, as in `gotFor()` (#791, D342),
 * a cheaper weather change's refund nobody has sent yet included (#925).
 */
export async function creditOwed(db: Db | Tx, accountId: string, exceptBookingId: string | null = null) {
  const r = await db.execute(sql`
    select case when b.status in ('cancelled', 'refunded', 'expired') then b.cancel_charge_pesewas else b.total_pesewas end as total_pesewas, b.credit_due_on::text as due,
      coalesce((select sum(p.amount_pesewas - coalesce((select sum(f.amount_pesewas) from payment_refund f where f.payment_id = p.id and f.status in ('processed', 'pending')), 0)) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null), 0)
      + coalesce((select sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end) from bank_transfer t where t.booking_id = b.id and t.status = 'received'), 0)
      - ${unsentSql(sql`b.id`)} as got
    from booking b
    where b.corporate_account_id = ${accountId}::uuid and b.on_credit_at is not null
      and (b.status not in ('cancelled', 'refunded', 'expired') or b.cancel_charge_pesewas > 0) ${exceptBookingId ? sql`and b.id <> ${exceptBookingId}::uuid` : sql``}`)
  const day = today()
  let owed = 0
  let overdue = false
  for (const x of r.rows as Array<{ total_pesewas: number | null, due: string | null, got: number | string }>) {
    const left = Math.max(0, Number(x.total_pesewas ?? 0) - Number(x.got))
    owed += left
    if (left > 0 && x.due && x.due < day) overdue = true
  }
  return { owedPesewas: owed, overdue }
}

/** A company's credit terms and where they stand, for its page */
export async function creditOf(accountId: string) {
  const db = getAdminDB()
  const [a] = await db.select({ days: corporateAccount.creditDays, limit: corporateAccount.creditLimitPesewas }).from(corporateAccount).where(eq(corporateAccount.id, accountId)).limit(1)
  if (!a?.days || !a.limit) return null
  const o = await creditOwed(db, accountId)
  return { days: a.days, limitPesewas: a.limit, owedPesewas: o.owedPesewas, leftPesewas: creditLeft(a.limit, o.owedPesewas), overdue: o.overdue }
}

/** Sets or takes off a company's credit terms (a sys-admin with two-step sign-in; the route checks). Bookings already on credit keep theirs */
export async function setCreditTerms(orgId: string, accountId: string, terms: CreditTerms | null, by: string) {
  if (terms) {
    // System → Bookings' bounds now (#663): terms already granted keep theirs
    const problems = creditProblems(terms, await rulesNow(COMPANY_RULES))
    if (problems.length) throw new CorporateError(422, problems[0]!.message, { problems })
  }
  const [done] = await getAdminDB().update(corporateAccount).set({ creditDays: terms?.days ?? null, creditLimitPesewas: terms?.limitPesewas ?? null })
    .where(and(eq(corporateAccount.id, accountId), eq(corporateAccount.organizationId, orgId))).returning({ name: corporateAccount.name })
  if (!done) throw new CorporateError(404, 'Company not found')
  await logAuditEvent({ userId: by, category: 'booking', action: terms ? 'company.credit_set' : 'company.credit_removed', targetType: 'corporate_account', targetId: accountId, details: JSON.stringify(terms ? { company: done.name, days: terms.days, limitPesewas: terms.limitPesewas } : { company: done.name }) })
  return { credit: terms }
}

/**
 * Confirms a whole booking on credit (D254): under the booking's lock and
 * the company's, everything is checked again (creditRefusal()), the total
 * must be what staff saw (`expectPesewas`, else 409), the places are taken
 * as a payment takes them (a place gone: 409, nothing changes), and the
 * booking is confirmed, or waits for its partner, with what's left due by
 * `credit_due_on`.
 */
export async function confirmOnCredit(orgId: string, code: string, expectPesewas: number, by: string) {
  const db = getAdminDB()
  // The host's partner answer window (#658), read before the transaction so it never waits on a second connection
  const answerWindow = await rulesNow(PARTNER_ANSWER_RULES, orgId)
  const out = await db.transaction(async (tx) => {
    const [found] = (await tx.execute(sql`select id from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string }>
    if (!found) throw new CorporateError(404, 'Booking not found')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    if (!b!.corporateAccountId) throw new CorporateError(409, 'Name the company this booking is for first.')
    // The company's lock, so two of its bookings can't both use the last of its credit
    const [a] = (await tx.execute(sql`select name, active, credit_days, credit_limit_pesewas from corporate_account where id = ${b!.corporateAccountId}::uuid for update`)).rows as Array<{ name: string, active: boolean, credit_days: number | null, credit_limit_pesewas: number | null }>
    const [open] = await tx.select({ number: invoice.number, totalPesewas: invoice.totalPesewas }).from(invoice).where(and(eq(invoice.bookingId, b!.id), eq(invoice.status, 'issued'))).limit(1)
    const got = await gotFor(tx, b!.id)
    const owed = await creditOwed(tx, b!.corporateAccountId, b!.id)
    const [{ now }] = (await tx.execute(sql`select now() as now`)).rows as Array<{ now: Date | string }>
    const at = new Date(now)
    const lapsed = b!.status === 'awaiting_payment' ? !b!.holdExpiresAt || b!.holdExpiresAt.getTime() <= at.getTime() : b!.status === 'quoted' ? !b!.quoteValidUntil || b!.quoteValidUntil < at.toISOString().slice(0, 10) : false
    const terms = a?.credit_days && a.credit_limit_pesewas ? { days: Number(a.credit_days), limitPesewas: Number(a.credit_limit_pesewas) } : null
    const why = creditRefusal({ status: b!.status, totalPesewas: b!.totalPesewas, split: !!b!.split, paidPesewas: got.anyPaid ? Math.max(1, got.paystack) : got.transfers, onCredit: !!b!.onCreditAt, invoiceInForce: !!open, invoicePesewas: open?.totalPesewas ?? null, terms, companyActive: !!a?.active, owedPesewas: owed.owedPesewas, overdue: owed.overdue, lapsed })
    if (why) throw new CorporateError(409, why)
    if (expectPesewas !== b!.totalPesewas) throw new CorporateError(409, 'The total has changed since you looked. Look again.')
    if (!await takePlaces(tx, b!.id)) throw new CorporateError(409, 'A place on this booking has gone since it was held, so it can\'t be confirmed. Quote it again.')
    await tx.update(bookingLine).set({ status: 'accepted' }).where(sql`${bookingLine.bookingId} = ${b!.id} and ${bookingLine.status} in ('held', 'quoted')`)
    const lines = await tx.select({ status: bookingLine.status }).from(bookingLine).where(eq(bookingLine.bookingId, b!.id))
    const partner = lines.some(l => l.status === 'requested')
    // The partner's clock starts now, as when money comes in (D8, D80), on the host's window or their own hours (#658, #677)
    if (partner) await startPartnerClocks(tx, b!, at, answerWindow)
    const dueOn = creditDueOn(b!.onDate, b!.nights, terms!.days)
    const status = partner ? 'awaiting_partner' as const : 'confirmed' as const
    // The due day is the balance's day, so Today, the late alerts and the booking page show it
    await tx.update(booking).set({ status, onCreditAt: at, creditDueOn: dueOn, balanceDueDate: dueOn }).where(eq(booking.id, b!.id))
    return { code: b!.code, from: b!.status, status, dueOn, company: a!.name, totalPesewas: b!.totalPesewas!, invoice: open!.number }
  })
  await logAuditEvent({ userId: by, category: 'booking', action: 'booking.on_credit', targetType: 'booking', targetId: code, details: JSON.stringify({ company: out.company, amountPesewas: out.totalPesewas, dueOn: out.dueOn, invoice: out.invoice }) })
  await logAuditEvent({ userId: by, category: 'booking', action: `booking.${out.status}`, targetType: 'booking', targetId: code, details: JSON.stringify({ from: out.from, onCredit: true }) })
  return { status: out.status, creditDueOn: out.dueOn }
}

/**
 * Settled by hand, no amount left to pay says an entry is there already
 * (#801, D369): the same money, day and bank reference again is refused, so
 * a retry after a lost answer, or two people, record it once. Two real ones
 * alike tell apart by the reference. Under the booking's lock.
 */
async function notTwice(tx: Tx, bookingId: string, direction: 'in' | 'out', t: { amountPesewas: number, onDay: string, reference: string }) {
  const [same] = await tx.select({ id: bankTransfer.id }).from(bankTransfer).where(and(eq(bankTransfer.bookingId, bookingId), eq(bankTransfer.direction, direction), eq(bankTransfer.status, 'received'), eq(bankTransfer.amountPesewas, t.amountPesewas), eq(bankTransfer.receivedOn, t.onDay), sql`lower(${bankTransfer.bankReference}) = lower(${t.reference.trim()})`)).limit(1)
  if (same) throw new CorporateError(409, 'This is recorded already: the same amount, day and reference. If the bank really moved it twice, add something to the reference to tell them apart.')
}

/**
 * Records a bank transfer on a booking on credit (D254), by a sys-admin with
 * two-step sign-in who has seen it in the account (the route checks). The
 * amount is checked against what is left under the booking's lock; when
 * Paystack payments and transfers make the total, the booking is paid.
 */
export async function recordTransfer(orgId: string, code: string, t: { amountPesewas: number, receivedOn: string, reference: string, /** Settled by hand: also puts the partners' and host's shares on the payout list (#921, D394) */ shares?: boolean }, by: string) {
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    const [found] = (await tx.execute(sql`select id from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string }>
    if (!found) throw new CorporateError(404, 'Booking not found')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    const got = await gotFor(tx, b!.id)
    const left = Math.max(0, owedInAll(b!) - got.paystack - got.transfers)
    const why = transferRefusal(t, { onCredit: !!b!.onCreditAt, status: b!.status, leftPesewas: left, chargePesewas: b!.cancelChargePesewas, roomPesewas: Math.max(0, (b!.totalPesewas ?? 0) - got.paystack - got.transfers), byHand: settledByHand(b!) }, today())
    if (why) throw new CorporateError(409, why)
    if (settledByHand(b!)) await notTwice(tx, b!.id, 'in', { amountPesewas: t.amountPesewas, onDay: t.receivedOn, reference: t.reference })
    const [row] = await tx.insert(bankTransfer).values({ organizationId: orgId, bookingId: b!.id, amountPesewas: t.amountPesewas, receivedOn: t.receivedOn, bankReference: t.reference.trim(), recordedBy: by }).returning({ id: bankTransfer.id })
    const paid = t.amountPesewas >= left && (b!.status === 'confirmed' || b!.status === 'balance_due')
    if (paid) await tx.update(booking).set({ status: 'paid' }).where(eq(booking.id, b!.id))
    // Money seen after the cancellation: what is above the charge is to be paid back, so a booking already refunded isn't any more (#632, D287)
    const back = backOwed(b!, { ...got, transfers: got.transfers + t.amountPesewas })
    // The same for one settled by hand, whose charge this is (#801)
    if ((back > 0 || settledByHand(b!)) && b!.status === 'refunded') await tx.update(booking).set({ status: 'cancelled' }).where(eq(booking.id, b!.id))
    // Only the guest's own cancellation keeps a charge, so only then is there a share of it (#921, D394)
    const shares = !!t.shares && settledByHand(b!) && b!.cancelReason === 'guest' && !b!.chargeSharesAt
    if (shares) await tx.update(booking).set({ chargeSharesAt: new Date() }).where(eq(booking.id, b!.id))
    return { id: row!.id, leftPesewas: Math.max(0, left - t.amountPesewas), paid, from: b!.status, back, shares }
  })
  await logAuditEvent({ userId: by, category: 'payment', action: 'booking.transfer_recorded', targetType: 'booking', targetId: code, details: JSON.stringify({ amountPesewas: t.amountPesewas, receivedOn: t.receivedOn, reference: t.reference.trim() }) })
  if (out.shares) await logAuditEvent({ userId: by, category: 'payment', action: 'booking.charge_shares_listed', targetType: 'booking', targetId: code, details: JSON.stringify({ with: 'transfer' }) })
  if (out.back) await raiseTransferBack(code, out.back)
  if (out.paid) await logAuditEvent({ userId: by, category: 'booking', action: 'booking.paid', targetType: 'booking', targetId: code, details: JSON.stringify({ from: out.from, by: 'bank transfer' }) })
  return out
}

/** The booking stands: what the company paid above its total goes back too, once an in-stay order it had paid for came off (#723, D336) */
const stands = (b: typeof booking.$inferSelect) => !!b.onCreditAt && !ENDED.includes(b.status)
/** What bank transfers still has to pay back: those above a cancelled booking's charge, or above the total of one that stands, less what went back already (#632, D287) */
const backOwed = (b: typeof booking.$inferSelect, got: { paystack: number, transfers: number }) => transfersToPayBack({ chargePesewas: b.cancelChargePesewas ?? (stands(b) ? b.totalPesewas : null), paystackPesewas: got.paystack, transfersPesewas: got.transfers })

/**
 * Records that a bank transfer was paid back after a cancellation (#632,
 * D287), or because an in-stay order the company had paid for came off (#723), by a sys-admin with two-step sign-in who has sent it from the
 * account (the route checks). The app moves no money here: it keeps what
 * left, when and the bank's reference, never more than is to go back,
 * worked out under the booking's lock. With nothing kept and everything
 * back, the booking is refunded. On one Finance settles by hand it keeps what
 * Finance did, up to what came by bank (#801, D369).
 */
export async function recordPayback(orgId: string, code: string, t: { amountPesewas: number, sentOn: string, reference: string }, by: string) {
  const out = await getAdminDB().transaction(async (tx) => {
    // It may take shares off the payout list (#921): the list's lock comes before the booking's
    await lockList(tx)
    const [found] = (await tx.execute(sql`select id from booking where code = ${code} and organization_id = ${orgId}::uuid for update`)).rows as Array<{ id: string }>
    if (!found) throw new CorporateError(404, 'Booking not found')
    const [b] = await tx.select().from(booking).where(eq(booking.id, found.id)).limit(1)
    const got = await gotFor(tx, b!.id)
    // Settled by hand, what goes back is Finance's to say: only what came by bank bounds it (#801, D369)
    const byHand = settledByHand(b!)
    const back = byHand ? byHandRoom({ totalPesewas: b!.totalPesewas, paystackPesewas: got.paystack, transfersPesewas: got.transfers }).backPesewas : backOwed(b!, got)
    const why = paybackRefusal(t, { settled: b!.cancelChargePesewas != null || stands(b!), backPesewas: back, byHand }, today())
    if (why) throw new CorporateError(409, why)
    if (byHand) await notTwice(tx, b!.id, 'out', { amountPesewas: t.amountPesewas, onDay: t.sentOn, reference: t.reference })
    await tx.insert(bankTransfer).values({ organizationId: orgId, bookingId: b!.id, direction: 'out', amountPesewas: t.amountPesewas, receivedOn: t.sentOn, bankReference: t.reference.trim(), recordedBy: by })
    const refunded = b!.status === 'cancelled' && !b!.cancelChargePesewas && t.amountPesewas >= back && got.paystack <= 0
    // All of it went back: there is no charge to share any more (#921)
    const shares = byHand && t.amountPesewas >= back ? await clearShares(tx, b!) : null
    if (refunded) await tx.update(booking).set({ status: 'refunded' }).where(eq(booking.id, b!.id))
    return { leftPesewas: back - t.amountPesewas, refunded, byHand, shares }
  })
  await logAuditEvent({ userId: by, category: 'payment', action: 'booking.transfer_paid_back', targetType: 'booking', targetId: code, details: JSON.stringify({ amountPesewas: t.amountPesewas, sentOn: t.sentOn, reference: t.reference.trim(), ...(out.byHand ? { byHand: true } : {}) }) })
  await auditSharesOff(by, code, out.shares, 'All of the company\'s money was paid back')
  if (!out.leftPesewas) await clearTransferBack(code)
  await settleStayOver(code)
  if (out.refunded) await logAuditEvent({ userId: by, category: 'booking', action: 'booking.refunded', targetType: 'booking', targetId: code, details: JSON.stringify({ from: 'cancelled', by: 'bank transfer paid back' }) })
  return { leftPesewas: out.leftPesewas, refunded: out.refunded, byHand: out.byHand }
}

/** Reverses a transfer recorded by mistake (D254): kept, marked reversed with the reason; a booking it had paid goes back to confirmed */
export async function reverseTransfer(orgId: string, id: string, reason: string, by: string) {
  const why = reason.trim()
  if (why.length < 3 || why.length > 300) throw new CorporateError(400, 'Say why it is reversed (3 to 300 characters).')
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    await lockList(tx) // as in recordPayback() (#921)
    const [t] = await tx.select().from(bankTransfer).where(and(eq(bankTransfer.id, id), eq(bankTransfer.organizationId, orgId))).limit(1)
    if (!t) throw new CorporateError(404, 'Transfer not found')
    await tx.execute(sql`select id from booking where id = ${t.bookingId}::uuid for update`)
    const [done] = await tx.update(bankTransfer).set({ status: 'reversed', reversedAt: new Date(), reversedBy: by, reverseReason: why }).where(and(eq(bankTransfer.id, id), eq(bankTransfer.status, 'received'))).returning({ id: bankTransfer.id })
    if (!done) throw new CorporateError(409, 'This transfer is reversed already.')
    const [b] = await tx.select().from(booking).where(eq(booking.id, t.bookingId)).limit(1)
    const got = await gotFor(tx, t.bookingId)
    // Money was paid back out of it (#632): the payback goes first, or the booking would have paid back what it never had
    if (got.transfers < 0) throw new CorporateError(409, 'Some of this was paid back to the company. Reverse the payback first.')
    // A payback that didn't happen after all: the booking still holds the company's money
    if (t.direction === 'out' && b!.status === 'refunded') await tx.update(booking).set({ status: 'cancelled' }).where(eq(booking.id, t.bookingId))
    // A charge that never came, on one settled by hand from which everything else had gone back: refunded again (#801)
    if (t.direction === 'in' && b!.status === 'cancelled' && settledByHand(b!) && got.paystack + got.transfers <= 0) {
      const [r] = (await tx.execute(sql`select exists (select 1 from payment_refund r where r.booking_id = ${t.bookingId}::uuid and r.status = 'pending') as waits,
        exists (select 1 from payment_refund r where r.booking_id = ${t.bookingId}::uuid and r.status = 'processed') or exists (select 1 from bank_transfer x where x.booking_id = ${t.bookingId}::uuid and x.direction = 'out' and x.status = 'received') as went`)).rows as [{ waits: boolean, went: boolean }]
      if (r.went && !r.waits) await tx.update(booking).set({ status: 'refunded' }).where(eq(booking.id, t.bookingId))
    }
    // The charge never came: its shares are asked about again with the next one (#921)
    const shares = t.direction === 'in' && got.transfers <= 0 ? await clearShares(tx, b!) : null
    const back = b!.status === 'paid' && got.paystack + got.transfers < (b!.totalPesewas ?? 0)
    if (back) await tx.update(booking).set({ status: 'confirmed' }).where(eq(booking.id, t.bookingId))
    return { code: b!.code, amountPesewas: t.amountPesewas, back, direction: t.direction, shares }
  })
  await logAuditEvent({ userId: by, category: 'payment', action: 'booking.transfer_reversed', targetType: 'booking', targetId: out.code, details: JSON.stringify({ amountPesewas: out.amountPesewas, reason: why, ...(out.direction === 'out' ? { paidBack: true } : {}) }) })
  await auditSharesOff(by, out.code, out.shares, 'The transfer was reversed')
  if (out.back) await logAuditEvent({ userId: by, category: 'booking', action: 'booking.confirmed', targetType: 'booking', targetId: out.code, details: JSON.stringify({ from: 'paid', by: 'transfer reversed' }) })
  return { status: 'reversed' as const }
}

/** A booking on credit for staff: its due day, what's left, whether it's overdue, and its transfers newest first */
export async function creditView(b: typeof booking.$inferSelect) {
  if (!b.onCreditAt) return null
  const db = getAdminDB()
  const got = await gotFor(db, b.id)
  const left = Math.max(0, owedInAll(b) - got.paystack - got.transfers)
  const open = !ENDED.includes(b.status) || !!b.cancelChargePesewas
  const transfers = await db.select({ id: bankTransfer.id, direction: bankTransfer.direction, amountPesewas: bankTransfer.amountPesewas, receivedOn: bankTransfer.receivedOn, reference: bankTransfer.bankReference, status: bankTransfer.status, reverseReason: bankTransfer.reverseReason, recordedAt: bankTransfer.recordedAt })
    .from(bankTransfer).where(eq(bankTransfer.bookingId, b.id)).orderBy(desc(bankTransfer.recordedAt))
  // A reminder that didn't go is tried again only while it is still due and money is left (#633)
  const trying = open && left > 0 && b.creditDueOn ? companyReminderDue({ dueOn: b.creditDueOn, onCreditOn: b.onCreditAt.toISOString().slice(0, 10) }, today(), await rulesNow(REMINDER_RULES)) : null
  return { onCreditAt: b.onCreditAt.toISOString(), dueOn: b.creditDueOn, /** The charge of a cancelled booking (#632, D287); null while it stands or when Finance settles it by hand */ chargePesewas: b.cancelChargePesewas, /** Transfers a person still has to pay back */ backPesewas: backOwed(b, got), leftPesewas: open ? left : 0, /** Settled outside the app: the most that can be recorded in and back by bank (#801, D369) */ byHand: settledByHand(b) ? { ...byHandRoom({ totalPesewas: b.totalPesewas, paystackPesewas: got.paystack, transfersPesewas: got.transfers }), /** The partners' and host's shares of the charge (#921, D394) */ shares: await chargeSharesOf(b) } : null, transferredPesewas: got.transfers, overdue: open && left > 0 && !!b.creditDueOn && b.creditDueOn < today(), transfers, /** The company's reminders (#633, D286), in words */ reminders: (['before', 'after'] as const).flatMap(k => b.creditReminders?.[k] ? [companyReminderWords(k, b.creditReminders[k]!, trying === k)] : []).filter(w => w != null) }
}

/** What a company can still do on credit for this booking, for the Company card: null without terms */
export async function creditOffer(b: typeof booking.$inferSelect) {
  if (!b.corporateAccountId || b.onCreditAt) return null
  const c = await creditOf(b.corporateAccountId)
  if (!c) return null
  const db = getAdminDB()
  const [open] = await db.select({ number: invoice.number, totalPesewas: invoice.totalPesewas }).from(invoice).where(and(eq(invoice.bookingId, b.id), eq(invoice.status, 'issued'))).limit(1)
  const [acct] = await db.select({ active: corporateAccount.active }).from(corporateAccount).where(eq(corporateAccount.id, b.corporateAccountId)).limit(1)
  const got = await gotFor(db, b.id)
  const lapsed = b.status === 'awaiting_payment' ? !b.holdExpiresAt || b.holdExpiresAt.getTime() <= Date.now() : b.status === 'quoted' ? !b.quoteValidUntil || b.quoteValidUntil < today() : false
  const why = creditRefusal({ status: b.status, totalPesewas: b.totalPesewas, split: !!b.split, paidPesewas: got.anyPaid ? Math.max(1, got.paystack) : 0, onCredit: false, invoiceInForce: !!open, invoicePesewas: open?.totalPesewas ?? null, terms: { days: c.days, limitPesewas: c.limitPesewas }, companyActive: !!acct?.active, owedPesewas: c.owedPesewas, overdue: c.overdue, lapsed })
  return { days: c.days, leftPesewas: c.leftPesewas, dueOn: creditDueOn(b.onDate, b.nights, c.days), totalPesewas: b.totalPesewas, refusal: why }
}
