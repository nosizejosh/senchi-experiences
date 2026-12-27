import { and, eq, isNull, sql } from 'drizzle-orm'
import { booking, moneyAttention, payment, paymentRefund, platformSetting } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { findRefund, refundOnce, RefundUnclear, verifyTransaction, type CreateRefundResult, type RefundOutcome } from '../../../payments/server/utils/paystack'
import { NEVER_OWNED, paymentNet, priceOffFrom, tripTotal } from '../../shared/utils/payments'
import { rulesFrom, rulesKey } from '../../../shared/shared/utils/ruleSettings'
import { MIN_REFUND_PESEWAS, REFUND_RULES, roundedUp, sentPesewas, TOO_SMALL, type RefundFor } from '../../shared/utils/refundRules'
import { BookingError } from './submitBooking'
import { auditCreditPaid, matchPaid, settleRefundRow } from './refundSettle'
import { creditCardForRefund } from './giftCardLedger'
import { raiseAttention } from './attention'

export type RefundReason = 'admin' | 'late_payment' | 'partner_declined' | 'cancelled' | 'overpaid'

/**
 * Under what Paystack sends, and it couldn't be rounded up (#981, D390): not
 * sent, failed, and a person's to pay. Trying again changes nothing. A mark
 * on the error, not a class of its own: `submitBooking.ts` and this file
 * import each other, so `BookingError` can't be extended as they load.
 */
const TOO_SMALL_ERRORS = new WeakMap<object, { refundId: string, amountPesewas: number }>()
export const refundTooSmall = (err: unknown) => (err && typeof err === 'object' ? TOO_SMALL_ERRORS.get(err) : undefined) ?? null

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
export interface PreparedRefund { refundId: string, transactionId: number | null, reference: string, /** What goes: what is owed, and what was added so Paystack takes it (#981) */ amount: number, full: boolean, giftCardId: string | null }

/**
 * What is added to a refund through Paystack so that it can go (#981, D390):
 * 0 for all but the few under GH₵1. The rule is read by whoever asks, on
 * their own connection, so a refund never waits for a second one.
 */
export async function addedTo(db: Pick<Tx, 'select'>, owedPesewas: number, leftPesewas: number): Promise<number> {
  if (owedPesewas <= 0 || owedPesewas >= MIN_REFUND_PESEWAS) return 0
  const [row] = await db.select({ value: platformSetting.value }).from(platformSetting).where(eq(platformSetting.key, rulesKey(REFUND_RULES))).limit(1)
  return roundedUp(owedPesewas, leftPesewas, rulesFrom(REFUND_RULES, row?.value).small)
}

type PayRow = typeof payment.$inferSelect
/**
 * How each part of a refund would go, for a window that shows it before it
 * is sent (#981, D390): what is added to it, or that it can't go at all.
 * `prepareRefund()` works out the same when it is reserved.
 */
export async function sendPlan<P extends { id: string, amountPesewas: number }>(db: Pick<Tx, 'select'>, parts: P[], payments: PayRow[], refunds: Array<typeof paymentRefund.$inferSelect>) {
  const out: Array<P & { roundedUpPesewas: number, /** A person pays it */ tooSmall: boolean }> = []
  for (const x of parts) {
    const p = payments.find(p => p.id === x.id)!
    const roundedUpPesewas = p.method === 'gift_card' ? 0 : await addedTo(db, x.amountPesewas, paymentNet(p, refunds).refundable)
    out.push({ ...x, roundedUpPesewas, tooSmall: p.method !== 'gift_card' && x.amountPesewas + roundedUpPesewas < MIN_REFUND_PESEWAS })
  }
  return { parts: out, /** What goes in all */ sendsPesewas: out.reduce((n, x) => n + (x.tooSmall ? 0 : sentPesewas(x)), 0) }
}

/**
 * A refund of this payment that was sent, or is being sent, with no answer
 * from Paystack kept, and no person has marked it resolved. Read under the
 * payment's lock, so it also sees one still waiting for Paystack.
 */
async function waitsForAnswer(tx: Tx, paymentId: string): Promise<boolean> {
  const { rows } = await tx.execute(sql`select 1 from payment_refund r where r.payment_id = ${paymentId}::uuid and r.status = 'pending' and r.paystack_refund_id is null
    and not exists (select 1 from money_attention a where a.dedupe_key = 'refund_unsent:' || r.id and a.status = 'resolved') limit 1`)
  return rows.length > 0
}

/**
 * The first half of a refund, inside the caller's transaction: the amount is
 * checked against the payment's own refunds under a row lock and a `pending`
 * refund row is written. Nothing is sent to Paystack yet (`sendRefund()`), so
 * a caller can reserve its refunds in the same transaction as the change that
 * owes them (#323): if the process stops before sending, the pending rows say
 * what is owed, and the payment sweep raises them for Josh (D83).
 * `byHand` (System → Payments): refused while an earlier refund of the
 * payment has no answer that a person has looked at, since the same part
 * would still fit in what's left (#752, D318). Under GH₵1 it is refused too:
 * a person asked for that amount, so it isn't raised behind their back.
 * Any other refund under GH₵1 is rounded up, as System → Bookings says
 * (#981, D390): `amount` is what goes, and the row keeps both parts.
 */
export async function prepareRefund(tx: Tx, paymentId: string, opts: { amountPesewas?: number, reason: RefundReason, userId?: string, byHand?: boolean, /** By hand: a goodwill, or so that a cheaper day can be chosen (#1062, D395) */ madeFor?: RefundFor }): Promise<PreparedRefund> {
  await tx.execute(sql`select id from payment where id = ${paymentId}::uuid for update`)
  const [p] = await tx.select().from(payment).where(eq(payment.id, paymentId)).limit(1)
  if (!p) throw new BookingError(404, 'Payment not found')
  // A gift card payment has no Paystack transaction: its refund goes back onto the card (#62, D170)
  if (p.status !== 'success' || (p.method === 'paystack' && !p.paystackTransactionId)) throw new BookingError(409, 'Only a successful payment can be refunded')
  if (opts.byHand && await waitsForAnswer(tx, p.id)) throw new BookingError(409, 'An earlier refund of this payment has no clear answer from Paystack yet, so it may have gone. Look for it in Paystack, then mark it resolved in card 8.')
  const refunds = await tx.select().from(paymentRefund).where(eq(paymentRefund.paymentId, p.id))
  const left = paymentNet(p, refunds).refundable
  // By hand, one Paystack refused after it was rounded up is that refund again, typed as it was owed or as it went (#981, D390): a new row with the same two parts
  const before = opts.byHand ? refunds.find(r => r.status === 'failed' && r.roundedUpPesewas > 0 && [r.amountPesewas, sentPesewas(r)].includes(opts.amountPesewas ?? 0)) : undefined
  const amount = before?.amountPesewas ?? opts.amountPesewas ?? left
  if (!Number.isInteger(amount) || amount <= 0) throw new BookingError(409, 'Nothing left to refund on this payment')
  if (amount > left) throw new BookingError(409, `At most ${(left / 100).toFixed(2)} cedis can still be refunded on this payment`)
  // Paystack sends nothing under GH₵1 (#981, D390); a gift card's refund is our own ledger's
  const paystack = p.method !== 'gift_card'
  const added = !paystack ? 0 : before ? roundedUp(amount, left, 'round_up') : await addedTo(tx, amount, left)
  if (paystack && opts.byHand && (before ? amount + added : amount) < MIN_REFUND_PESEWAS) throw new BookingError(400, left < MIN_REFUND_PESEWAS ? `Only ${(left / 100).toFixed(2)} cedis is left on this payment, and Paystack sends nothing under 1.00. Pay it by mobile money.` : 'Paystack sends nothing under 1.00 cedis. Refund 1.00 or more, or pay it by mobile money.')
  // Trying again what a weather change gave back and Paystack refused (#642, D288): the new row takes its place, so it comes off the payer's share once
  const refused = refunds.find(r => r.status === 'failed' && r.weatherChangeId && r.amountPesewas === amount)
  if (refused) await tx.update(paymentRefund).set({ weatherChangeId: null }).where(eq(paymentRefund.id, refused.id))
  // By hand again, one that was never the booking's (paid late or twice) and Paystack refused: still that, so nothing counts it as a goodwill (#997)
  const again = opts.byHand ? refunds.find(r => r.status === 'failed' && NEVER_OWNED.has(r.reason) && r.amountPesewas === amount) : undefined
  // By hand for a cheaper day (#1062, D395). One Paystack refused after its price had come down is that refund again, whatever is picked.
  // Not an order's from the flat, which has its own price, nor on a company's credit, where every refund is owed again (D342)
  const cheaper = opts.byHand && !again ? refunds.find(r => r.status === 'failed' && !!r.priceOffPesewas && r.amountPesewas === amount) : undefined
  if (cheaper) await tx.update(paymentRefund).set({ priceOffPesewas: 0 }).where(eq(paymentRefund.id, cheaper.id))
  const [b] = await tx.select().from(booking).where(eq(booking.id, p.bookingId)).limit(1)
  const forDay = !!opts.byHand && !again && !refused && opts.madeFor === 'cheaper_day' && !p.stayOrderId && !b!.onCreditAt
  const from = cheaper?.priceOffFromPesewas ?? (forDay ? priceOffFrom(tripTotal(b!) ?? 0, await tx.select().from(paymentRefund).where(eq(paymentRefund.bookingId, p.bookingId))) : null)
  const [r] = await tx.insert(paymentRefund).values({
    priceOffPesewas: cheaper?.priceOffPesewas ?? (forDay ? 0 : null),
    priceOffFromPesewas: from,
    weatherChangeId: refused?.weatherChangeId ?? null,
    organizationId: p.organizationId,
    bookingId: p.bookingId,
    paymentId: p.id,
    amountPesewas: amount,
    roundedUpPesewas: added,
    reason: again?.reason ?? opts.reason,
    requestedBy: opts.userId ?? null
  }).returning({ id: paymentRefund.id })
  return { refundId: r!.id, transactionId: p.paystackTransactionId, reference: p.reference, amount: amount + added, full: amount + added === p.amountPesewas, giftCardId: p.method === 'gift_card' ? p.giftCardId : null }
}

/**
 * No clear answer from Paystack, even when asked for it by our own reference (#752, D318; #778, D368): the row stays `pending`, so the
 * money counts as going back and nothing sends it again, and a person is
 * asked to look in Paystack. The key is the payment sweep's for a refund with
 * no Paystack id, so the two raise one item between them.
 */
async function leaveUnclear(prepared: PreparedRefund, opts: { reason: RefundReason, userId?: string }, cause: unknown): Promise<RefundUnclear> {
  console.error(`[payments] No clear answer to the refund on ${prepared.reference}: ${String((cause as Error)?.message ?? cause).slice(0, 160)}`)
  const code = await getAdminDB().select({ code: booking.code }).from(paymentRefund).innerJoin(booking, eq(booking.id, paymentRefund.bookingId)).where(eq(paymentRefund.id, prepared.refundId)).limit(1).then(r => r[0]?.code ?? null, () => null)
  if (code) await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_unclear', targetType: 'booking', targetId: code, status: 'pending', details: JSON.stringify({ amountPesewas: prepared.amount, reason: opts.reason, reference: prepared.reference }) })
  await raiseAttention({ kind: 'refund_not_started', key: `refund_unsent:${prepared.refundId}`, bookingCode: code, reference: prepared.reference, amountPesewas: prepared.amount, detail: `Paystack gave no clear answer to a refund of ${(prepared.amount / 100).toFixed(2)} cedis, so it may have gone. It counts as on its way and isn't sent again. Look for it in Paystack before anything else.` })
  return cause instanceof RefundUnclear ? cause : new RefundUnclear({ cause })
}

/**
 * The second half: asks Paystack for a prepared refund. A clear no marks the
 * row failed and throws. A lost answer is looked for by our own reference and
 * closed here when Paystack knows (`refundOnce()`, #778, D368). Still no
 * clear answer leaves it pending, raises it for a person and throws
 * `RefundUnclear` (#752, D318): whoever catches that must not say Paystack
 * refused it, or make the money owed again. `askFirst`: it may have been sent
 * before a stop, so Paystack is asked before anything goes. A gift card
 * payment's refund goes back onto the card at once, never to cash (#62,
 * D170), and the refund is processed.
 */
export async function sendRefund(prepared: PreparedRefund, opts: { reason: RefundReason, userId?: string, askFirst?: boolean }) {
  const db = getAdminDB()
  if (prepared.giftCardId) {
    const back = await creditCardForRefund(prepared, opts)
    await settleRefundRow(prepared.refundId, 'processed')
    return { refundId: prepared.refundId, paystackRefundId: null, amountPesewas: prepared.amount, status: 'processed', reference: prepared.reference, giftCardBalancePesewas: back.balancePesewas }
  }
  // Under what Paystack sends and not rounded up (#981, D390): not asked, so it never goes round again. The caller raises it with these words
  if (prepared.amount < MIN_REFUND_PESEWAS) {
    if (!await followRefund(prepared.refundId, true)) throw new RefundUnclear()
    const err = new BookingError(409, TOO_SMALL)
    TOO_SMALL_ERRORS.set(err, { refundId: prepared.refundId, amountPesewas: prepared.amount })
    throw err
  }
  // On credit the money is owed again from now, so the booking isn't Paid (#899, D342)
  await followRefund(prepared.refundId)
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  let res: RefundOutcome
  try {
    // One that may have gone before a stop is never called failed because this server can't ask
    if (!secretKey) throw opts.askFirst ? new RefundUnclear() : new BookingError(500, 'Paystack is not configured')
    // A full refund is sent without an amount, as Paystack prefers; a partial one names it
    // Its own id goes with it as the reference, so Paystack's notice can name it (#777, D341)
    res = await refundOnce({ transactionId: prepared.transactionId!, amountPesewas: prepared.amount, full: prepared.full, reference: prepared.refundId }, secretKey, { askFirst: opts.askFirst })
  }
  catch (err) {
    if (err instanceof RefundUnclear) throw await leaveUnclear(prepared, opts, err.cause ?? err)
    // Only while it still waits: news of it may have settled it meanwhile
    const said = await followRefund(prepared.refundId, true)
    if (!said) throw new RefundUnclear({ cause: err })
    throw err
  }
  // Paystack has taken it: a problem on our side from here never makes it failed
  try {
    await db.update(paymentRefund).set({ paystackRefundId: res.id }).where(eq(paymentRefund.id, prepared.refundId))
  }
  catch (err) {
    throw await leaveUnclear(prepared, opts, err)
  }
  await logAuditEvent({ userId: opts.userId, category: 'payment', action: 'payment.refund_requested', targetType: 'payment', targetId: prepared.reference, details: JSON.stringify({ amountPesewas: prepared.amount, reason: opts.reason, paystackRefundId: res.id, ...(res.how === 'sent' ? {} : { how: res.how }) }) })
  await settleFound(prepared.refundId, res)
  return { refundId: prepared.refundId, paystackRefundId: res.id, amountPesewas: prepared.amount, status: res.status, reference: prepared.reference }
}

/** A booking on credit, or whose price a refund for a cheaper day came off (#1062), follows a refund that starts, whoever asked for it, and one that never went (#899); with `failed`, the refund is failed first, while it still waits */
async function followRefund(refundId: string, failed = false): Promise<boolean> {
  const { ok, credit } = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select id from booking where id = (select booking_id from payment_refund where id = ${refundId}::uuid) for update`)
    const still = and(eq(paymentRefund.id, refundId), eq(paymentRefund.status, 'pending'))
    const [r] = failed
      ? await tx.update(paymentRefund).set({ status: 'failed' }).where(still).returning({ bookingId: paymentRefund.bookingId, reason: paymentRefund.reason, priceOffPesewas: paymentRefund.priceOffPesewas })
      : await tx.select({ bookingId: paymentRefund.bookingId, reason: paymentRefund.reason, priceOffPesewas: paymentRefund.priceOffPesewas }).from(paymentRefund).where(still)
    return { ok: !!r, credit: r ? await matchPaid(tx, r.bookingId, r) : null }
  })
  await auditCreditPaid(credit)
  return ok
}

/** Found by our own reference and already over at Paystack: its notice may have come while nobody knew the refund, so it is settled here */
async function settleFound(refundId: string, res: CreateRefundResult & { how?: string }) {
  if (res.how !== 'found' || (res.status !== 'processed' && res.status !== 'failed')) return
  // Paystack has it, so trouble on our side is never a refusal: it stays pending with its id, for its notice or a person
  await settleRefundRow(refundId, res.status, { paystackRefundId: res.id, onlyPending: true })
    .catch((err: unknown) => console.error(`[refunds] ${refundId} is ${res.status} at Paystack and couldn't be settled: ${String((err as Error)?.message ?? err).slice(0, 160)}`))
}

/** Still waiting, with no answer and nobody told: read again just before it is sent, as another server's sweep, or a person, may have got to it */
async function stillUnasked(refundId: string): Promise<boolean> {
  const r = await getAdminDB().execute(sql`
    select 1 from payment_refund r where r.id = ${refundId}::uuid and r.status = 'pending' and r.paystack_refund_id is null
      and not exists (select 1 from money_attention a where a.dedupe_key = 'refund_unsent:' || r.id)`)
  return r.rows.length > 0
}

/** At most this many refunds with no answer are asked about in one sweep: each can take over a minute when Paystack is slow */
const ASK_AT_ONCE = 8
/** One a person already looks at is asked about once an hour, for 30 days */
const ASKED_EVERY_MS = 60 * 60_000
const lastAsked = new Map<string, number>()

interface Unanswered { id: string, amount_pesewas: number, payment_amount: number, reason: RefundReason, reference: string, transaction_id: string | number | null, code: string, raised: boolean }

/**
 * Refunds with no answer from Paystack kept for 10 minutes (#323, #752),
 * closed by asking Paystack for our own reference (#778, D368). Called by the
 * payment sweep.
 *
 * - One nobody was told about (the server stopped before or while sending):
 *   found, it goes on from there; clearly not there, it is sent; still
 *   unclear, it is raised. A clear no is marked failed and raised.
 * - One already raised is a person's: they may be refunding it in Paystack,
 *   so it is only looked for, never sent. Found, its item is closed.
 */
export async function closeUnansweredRefunds(now = Date.now()): Promise<{ closed: number, raised: number }> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select r.id, r.amount_pesewas + r.rounded_up_pesewas as amount_pesewas, p.amount_pesewas as payment_amount, r.reason, p.reference, p.paystack_transaction_id as transaction_id, b.code,
      exists (select 1 from money_attention a where a.dedupe_key = 'refund_unsent:' || r.id) as raised
    from payment_refund r join payment p on p.id = r.payment_id join booking b on b.id = r.booking_id
    where r.status = 'pending' and r.paystack_refund_id is null and p.method <> 'gift_card'
      and r.created_at < now() - interval '10 minutes'
      -- A person's for a month: no longer asked about
      and (r.created_at > now() - interval '30 days' or not exists (select 1 from money_attention a where a.dedupe_key = 'refund_unsent:' || r.id))
    order by raised, r.created_at limit 200`)).rows as unknown as Unanswered[]
  for (const [id, at] of lastAsked) if (now - at >= ASKED_EVERY_MS) lastAsked.delete(id)
  let closed = 0
  let raised = 0
  for (const u of rows.filter(u => !u.raised || !lastAsked.has(u.id)).slice(0, ASK_AT_ONCE)) {
    const amount = Number(u.amount_pesewas)
    const prepared: PreparedRefund = { refundId: u.id, transactionId: u.transaction_id == null ? null : Number(u.transaction_id), reference: u.reference, amount, full: amount === Number(u.payment_amount), giftCardId: null }
    try {
      if (u.raised) {
        lastAsked.set(u.id, now)
        if (prepared.transactionId && await closeRaised(prepared, u.code)) closed++
      }
      else if (await stillUnasked(u.id)) {
        await sendRefund(prepared, { reason: u.reason, askFirst: true })
        closed++
      }
    }
    catch (err) {
      // Still unclear: `sendRefund()` has raised it. Paystack said no: failed, and the guest is still owed it
      if (!(err instanceof RefundUnclear)) await raiseAttention({ kind: 'refund_failed', key: `refund_failed:${u.id}`, bookingCode: u.code, reference: u.reference, amountPesewas: amount, detail: `A refund of ${(amount / 100).toFixed(2)} cedis was owed and hadn't gone, and Paystack refused it: ${String((err as Error).message).slice(0, 150)}. The guest hasn't got this money back yet.` })
      raised++
    }
  }
  return { closed, raised }
}

/** Looks for a refund a person was told about; found, its Paystack id is kept, it is settled if it is over, and the item is closed */
async function closeRaised(prepared: PreparedRefund, code: string): Promise<boolean> {
  const db = getAdminDB()
  const there = await findRefund({ transactionId: prepared.transactionId!, amountPesewas: prepared.amount, reference: prepared.refundId }, String(useRuntimeConfig().paystackSecretKey || '')).catch(() => null)
  if (!there) return false
  const [kept] = await db.update(paymentRefund).set({ paystackRefundId: there.id }).where(and(eq(paymentRefund.id, prepared.refundId), eq(paymentRefund.status, 'pending'), isNull(paymentRefund.paystackRefundId))).returning({ id: paymentRefund.id })
  if (!kept) return false
  await logAuditEvent({ category: 'payment', action: 'payment.refund_found', targetType: 'booking', targetId: code, details: JSON.stringify({ amountPesewas: prepared.amount, reference: prepared.reference, paystackRefundId: there.id }) })
  await settleFound(prepared.refundId, { ...there, how: 'found' })
  await db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.dedupeKey, `refund_unsent:${prepared.refundId}`), eq(moneyAttention.status, 'open')))
  return true
}

/**
 * A refund of a payment with no booking (a console test charge, a gift card's
 * purchase from card 3) that a person was told about: looked for by its
 * item's id, which was its reference (#847), once an hour for 30 days, and its
 * item closed when Paystack has it. Never sent. Called by the payment sweep.
 */
export async function closeConsoleRefunds(now = Date.now()): Promise<number> {
  const db = getAdminDB()
  const secretKey = String(useRuntimeConfig().paystackSecretKey || '')
  const rows = (await db.execute(sql`
    select id, reference, amount_pesewas from money_attention
    where status = 'open' and dedupe_key like 'console\_refund\_unclear:%' and reference is not null and amount_pesewas is not null
      and created_at < now() - interval '10 minutes' and created_at > now() - interval '30 days'
    order by created_at desc limit 50`)).rows as Array<{ id: string, reference: string, amount_pesewas: number }>
  let closed = 0
  for (const r of rows.filter(r => !lastAsked.has(r.id)).slice(0, ASK_AT_ONCE)) {
    lastAsked.set(r.id, now)
    const tx = await verifyTransaction(r.reference, secretKey).catch(() => null)
    const there = tx?.transactionId ? await findRefund({ transactionId: tx.transactionId, amountPesewas: Number(r.amount_pesewas), reference: r.id }, secretKey).catch(() => null) : null
    if (!there) continue
    await db.update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.id, r.id), eq(moneyAttention.status, 'open')))
    await logAuditEvent({ category: 'payment', action: 'payment.refund_found', targetType: 'payment', targetId: r.reference, details: JSON.stringify({ amountPesewas: Number(r.amount_pesewas), paystackRefundId: there.id }) })
    closed++
  }
  return closed
}

/**
 * Refunds Paystack refused that nobody was told about (#847, D368): the
 * server stopped between marking one failed and raising it. The latest try of
 * each payment, 10 minutes on. Not one a person sent from System → Payments
 * (they read the refusal), nor one whose payment has an open item since. An
 * in-stay item whose refund failed that way is owed again on Today, as when
 * its refusal is read (D312), while the booking stands; one that ended is
 * raised like any other. Called by the payment sweep.
 */
export async function raiseUntoldFailures(): Promise<number> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select r.id, r.amount_pesewas, r.amount_pesewas + r.rounded_up_pesewas as sent, p.reference, b.code from payment_refund r join payment p on p.id = r.payment_id join booking b on b.id = r.booking_id
    where r.status = 'failed' and r.updated_at < now() - interval '10 minutes' and r.updated_at > now() - interval '30 days'
      and not (r.reason in ('admin', 'late_payment', 'overpaid') and r.requested_by is not null and r.weather_change_id is null)
      -- A standing booking's in-stay item is owed on Today instead: below, or by whoever read the refusal
      and (p.stay_order_id is null or r.reason = 'late_payment' or b.status in ('cancelled', 'refunded'))
      and not exists (select 1 from payment_refund x where x.payment_id = r.payment_id and x.created_at > r.created_at)
      and not exists (select 1 from money_attention a where a.dedupe_key in ('refund_not_started:' || r.id, 'refund_failed:' || r.id, 'refund_failed:' || r.paystack_refund_id, 'gift_return:' || r.id)
        or (a.dedupe_key = 'refund_not_started:' || r.payment_id and a.created_at >= r.created_at)
        or (a.reference = p.reference and a.status = 'open' and a.created_at >= r.created_at and a.kind in ('refund_failed', 'refund_not_started')))
    order by r.updated_at limit 50`)).rows as Array<{ id: string, amount_pesewas: number, sent: number, reference: string, code: string }>
  for (const r of rows) {
    await raiseAttention({ kind: 'refund_failed', key: `refund_failed:${r.id}`, bookingCode: r.code, reference: r.reference, amountPesewas: r.amount_pesewas, detail: `${r.sent < MIN_REFUND_PESEWAS ? `A refund of ${(r.amount_pesewas / 100).toFixed(2)} cedis can't go. ${TOO_SMALL}` : `Paystack refused a refund of ${(r.amount_pesewas / 100).toFixed(2)} cedis, and the server stopped before saying so. The guest hasn't got this money back yet.`}` })
  }
  const items = (await db.execute(sql`
    update stay_order_item i set refund_id = null from payment_refund r, booking b
    where r.id = i.refund_id and b.id = r.booking_id and b.status not in ('cancelled', 'refunded') and r.status = 'failed' and r.updated_at < now() - interval '10 minutes'
    returning i.id, i.label, i.amount_pesewas, b.code`)).rows as Array<{ id: string, label: string, amount_pesewas: number, code: string }>
  for (const i of items) {
    await db.delete(moneyAttention).where(and(eq(moneyAttention.dedupeKey, `in_stay_cant:${i.id}`), eq(moneyAttention.status, 'resolved')))
    await raiseAttention({ kind: 'refund_not_started', key: `in_stay_cant:${i.id}`, bookingCode: i.code, amountPesewas: i.amount_pesewas, detail: `Paystack refused the refund of "${i.label}", ordered in the flat, so ${(i.amount_pesewas / 100).toFixed(2)} cedis is still owed to the guest. An owner or admin of the host sends it from Today, with two-step sign-in.` })
  }
  return rows.length + items.length
}

/**
 * A gift card payment's refund that was reserved and never finished: the
 * server stopped before the card had its money, or before the refund was
 * marked processed (#792, D343). Safe to repeat: the card is credited once
 * per refund (`creditCardForRefund()`). A failure is raised, and the next
 * sweep tries again; once one works, its item is closed.
 */
export async function finishCardRefund(r: { refundId: string, reference: string, amount: number, giftCardId: string, reason: RefundReason, code: string }) {
  try {
    await sendRefund({ refundId: r.refundId, transactionId: null, reference: r.reference, amount: r.amount, full: false, giftCardId: r.giftCardId }, { reason: r.reason })
    await getAdminDB().update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.dedupeKey, `gift_return:${r.refundId}`), eq(moneyAttention.status, 'open')))
  }
  catch (err) {
    console.error(`[gift cards] Could not finish a refund onto a card: ${String((err as Error).message).slice(0, 120)}`)
    await raiseAttention({ kind: 'refund_not_started', key: `gift_return:${r.refundId}`, bookingCode: r.code, reference: r.reference, amountPesewas: r.amount, detail: 'A gift card paid this, and putting its refund back onto the card failed. The next sweep tries again.' })
  }
}

/**
 * Refunds one payment (#104): the whole of what's left of it, or part. The
 * amount is checked against that payment's own refunds under a row lock, so
 * two refunds at once can never return more than was paid. The refund row
 * is written `pending` before Paystack is asked, and stays pending until
 * Paystack's refund.processed or refund.failed (#37).
 */
export async function refundPayment(paymentId: string, opts: { amountPesewas?: number, reason: RefundReason, userId?: string, byHand?: boolean, madeFor?: RefundFor }) {
  const prepared = await getAdminDB().transaction(async (tx) => {
    // The booking first, then the payment, as everywhere: a partner's no holds the booking while it reserves its refunds, and the other order would deadlock with it (#792)
    await tx.execute(sql`select id from booking where id = (select booking_id from payment where id = ${paymentId}::uuid) for update`)
    return prepareRefund(tx, paymentId, opts)
  })
  if (!prepared.giftCardId && !useRuntimeConfig().paystackSecretKey) {
    await getAdminDB().update(paymentRefund).set({ status: 'failed' }).where(eq(paymentRefund.id, prepared.refundId))
    throw new BookingError(500, 'Paystack is not configured')
  }
  return sendRefund(prepared, opts)
}
