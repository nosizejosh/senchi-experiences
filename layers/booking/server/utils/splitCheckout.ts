import { and, eq, inArray, sql } from 'drizzle-orm'
import { paymentSplit, payout, payoutCredit } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { withholdingOn } from '../../../catalogue/shared/utils/tax'
import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import type { VerifyTransactionResult } from '../../../payments/server/utils/paystack'
import { accraDate } from '../../shared/utils/payouts'
import { PARTNER_PAYOUT_RULES } from '../../shared/utils/partnerPayoutRules'
import { bySubaccount, fitShares, splittable, takeCredits, type SplitLine, type SplitShare } from '../../shared/utils/splitCheckout'
import { feeRate, PAYSTACK_RULES } from '../../shared/utils/termsFeesRules'
import { raiseAttention } from './attention'
import { payeeYear } from './payeeYear'

/**
 * Partners' shares at checkout (#67, D290). Paystack splits the guest's
 * payment to each partner's subaccount; the payout list then counts what
 * they already have. Off unless NUXT_PAYOUTS_ENABLED and System → Payments'
 * setting are both on. Amounts come only from the booking, never a request,
 * and a share counts as paid only on Paystack's own record of the payment.
 */
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

export interface PlannedShare extends SplitShare { withheldPesewas: number }

/**
 * The shares for the payment that completes a booking, worked out inside the
 * checkout's lock. None for a split or on-credit booking, a part payment,
 * or while any stop waits for an answer (its no refunds the whole booking).
 */
export async function planShares(tx: Tx, b: { id: string, organizationId: string, split: unknown, onCreditAt: Date | null }, o: { chargePesewas: number, completes: boolean }): Promise<PlannedShare[]> {
  if (!o.completes || b.split || b.onCreditAt) return []
  const service = usePayoutService()
  if (!service.enabled || service.resolveProvider('GH') !== 'paystack') return []
  if ((await rulesNow(PARTNER_PAYOUT_RULES)).splitAtCheckout !== 'on') return []
  const rows = (await tx.execute(sql`
    select l.id, l.supplier_organization_id as partner_id, l.organization_id as host_id, l.status, l.on_date::text as on_date, l.units, l.unit_net_pesewas, l.partner_terms, l.swapped_at,
      case when pp.payout_usable_from is null or pp.payout_usable_from <= now() then pp.payout_subaccount_ref end as subaccount,
      (exists (select 1 from payment_split s where s.booking_line_id = l.id and s.status in ('settled', 'unclear')) or exists (select 1 from payout_item i where i.booking_line_id = l.id)) as already
    from booking_line l left join partner_profile pp on pp.organization_id = l.supplier_organization_id
    where l.booking_id = ${b.id}::uuid`)).rows as Array<Record<string, unknown>>
  const subaccounts = new Map(rows.map(r => [String(r.id), r.subaccount == null ? null : String(r.subaccount)]))
  const lines: SplitLine[] = rows.map(r => ({
    id: String(r.id),
    partnerId: r.partner_id == null ? null : String(r.partner_id),
    hostId: String(r.host_id),
    status: String(r.status),
    onDate: String(r.on_date),
    units: r.units == null ? null : Number(r.units),
    unitNetPesewas: r.unit_net_pesewas == null ? null : Number(r.unit_net_pesewas),
    partnerTerms: (r.partner_terms ?? null) as PartnerTier[] | null,
    swapped: r.swapped_at != null,
    alreadySplit: Boolean(r.already)
  }))
  const wht = (await getTaxSettings()).settings.withholding
  // What each partner has had this year, plus the shares before this one, decides whether tax is withheld (D216)
  const years = new Map<string, number>()
  const shares: PlannedShare[] = []
  for (const l of splittable(lines, accraDate())) {
    const subaccount = subaccounts.get(l.id)
    if (!subaccount) continue
    const partnerId = l.partnerId!
    if (!years.has(partnerId)) years.set(partnerId, await payeeYear(tx, { partnerId }))
    const due = l.units! * l.unitNetPesewas!
    const w = withholdingOn(due, { partnerId }, years.get(partnerId)!, wht)
    years.set(partnerId, years.get(partnerId)! + due)
    shares.push({ lineId: l.id, partnerId, subaccount, amountPesewas: w.paidPesewas, withheldPesewas: w.withheldPesewas })
  }
  if (!shares.length) return []
  const kept = new Set(fitShares(shares, o.chargePesewas, feeRate(await rulesNow(PAYSTACK_RULES))).map(s => s.lineId))
  return shares.filter(s => kept.has(s.lineId))
}

export async function keepShares(tx: Tx, orgId: string, paymentId: string, shares: PlannedShare[]) {
  if (!shares.length) return
  await tx.insert(paymentSplit).values(shares.map(s => ({ organizationId: orgId, paymentId, bookingLineId: s.lineId, partnerOrganizationId: s.partnerId, subaccountRef: s.subaccount, amountPesewas: s.amountPesewas })))
}

/**
 * Once Paystack says the guest paid: each share counts only if Paystack's own
 * record shows exactly it. Otherwise it is `unclear`: its payout waits
 * and a person looks, because guessing either way pays a partner twice or
 * not at all. Safe to run twice.
 */
export async function settleShares(paymentId: string, o: { reference: string, bookingCode: string | null, shares: VerifyTransactionResult['splitShares'] }) {
  const db = getAdminDB()
  const rows = await db.select().from(paymentSplit).where(and(eq(paymentSplit.paymentId, paymentId), eq(paymentSplit.status, 'pending')))
  if (!rows.length) return
  const asked = bySubaccount(rows.map(r => ({ subaccount: r.subaccountRef, amountPesewas: r.amountPesewas })))
  const got = new Map((o.shares ?? []).map(s => [s.subaccount, s.amountPesewas]))
  for (const a of asked) {
    const ok = got.get(a.subaccount) === a.share
    const note = ok ? 'Paystack\'s record shows the share' : o.shares ? `Paystack's record shows ${got.get(a.subaccount) ?? 0} pesewas, not ${a.share}` : 'Paystack\'s record shows no split'
    const done = await db.update(paymentSplit).set({ status: ok ? 'settled' : 'unclear', note, settledAt: ok ? new Date() : null })
      .where(and(eq(paymentSplit.paymentId, paymentId), eq(paymentSplit.subaccountRef, a.subaccount), eq(paymentSplit.status, 'pending'))).returning({ id: paymentSplit.id })
    if (!done.length) continue
    await logAuditEvent({ category: 'payment', action: ok ? 'split.settled' : 'split.unclear', targetType: 'payment', targetId: o.reference, status: ok ? 'success' : 'failure', details: JSON.stringify({ subaccount: a.subaccount, amountPesewas: a.share, note }) })
    if (!ok) await raiseAttention({ kind: 'payout_problem', key: `split_unclear:${paymentId}:${a.subaccount}`, bookingCode: o.bookingCode, reference: o.reference, amountPesewas: a.share, detail: `A partner's share of this payment should have gone to it at checkout, but ${note}. Its payout waits until you check the payment in Paystack and say so on Payouts.` })
  }
}

/** A stop that will never be owed: said no to, swapped or cancelled, or on a booking that ended, and on no payout */
const neverOwed = sql`(not exists (select 1 from payout_item i where i.booking_line_id = s.booking_line_id)
  and (l.status in ('cancelled', 'declined') or b.status in ('cancelled', 'refunded', 'expired')))`

/**
 * Counts what the partner already has against one owed payout, inside the
 * list's lock: first the shares of its own stops, then shares that were for
 * nothing in the end (a refunded booking, or a stop paid for twice). A share
 * for a trip still to come is never taken off another trip's payout. A payout
 * wholly covered is paid: nothing is left to send.
 */
export async function creditPayout(tx: Tx, payoutId: string) {
  const [p] = await tx.select().from(payout).where(and(eq(payout.id, payoutId), eq(payout.status, 'owed'))).limit(1)
  if (!p?.partnerOrganizationId) return null
  await tx.delete(payoutCredit).where(eq(payoutCredit.payoutId, p.id))
  const credits = (await tx.execute(sql`
    select s.id, s.amount_pesewas - coalesce((select sum(c.amount_pesewas) from payout_credit c where c.payment_split_id = s.id), 0)::int as remaining,
      exists (select 1 from payout_item i where i.booking_line_id = s.booking_line_id and i.payout_id = ${p.id}::uuid) as own
    from payment_split s join booking_line l on l.id = s.booking_line_id join booking b on b.id = l.booking_id
    where s.organization_id = ${p.organizationId}::uuid and s.partner_organization_id = ${p.partnerOrganizationId}::uuid and s.status = 'settled'
      and (exists (select 1 from payout_item i join payout o on o.id = i.payout_id where i.booking_line_id = s.booking_line_id and (o.id = ${p.id}::uuid or o.status = 'paid')) or ${neverOwed})
    order by own desc, s.settled_at, s.id
    for update of s`)).rows as Array<{ id: string, remaining: number }>
  const take = takeCredits(p.amountPesewas - p.withheldPesewas, credits.map(c => ({ id: c.id, remaining: Number(c.remaining) })))
  const splitPesewas = take.reduce((n, t) => n + t.amountPesewas, 0)
  if (take.length) await tx.insert(payoutCredit).values(take.map(t => ({ organizationId: p.organizationId, payoutId: p.id, paymentSplitId: t.id, amountPesewas: t.amountPesewas })))
  const whole = splitPesewas > 0 && splitPesewas === p.amountPesewas - p.withheldPesewas && !(await unclearOn(tx, p.id))
  await tx.update(payout).set({ splitPesewas, ...(whole ? { status: 'paid', reference: 'At checkout', paidAt: new Date(), failure: null } : {}) }).where(eq(payout.id, p.id))
  return whole ? p.code : null
}

/** Why a payout can't be paid yet: a share its stops had at checkout is unclear, or settled since the list was last built */
export async function payoutBlocked(payoutId: string): Promise<string | null> {
  const db = getAdminDB()
  if (await unclearOn(db, payoutId)) return 'A share of this payout may have gone to the partner at checkout. Check it under Paid at checkout first.'
  const r = await db.execute(sql`
    select 1 from payment_split s join payout_item i on i.booking_line_id = s.booking_line_id
    where i.payout_id = ${payoutId}::uuid and s.status = 'settled'
      and s.amount_pesewas > coalesce((select sum(c.amount_pesewas) from payout_credit c where c.payment_split_id = s.id), 0) limit 1`)
  return r.rows.length ? 'The partner had part of this at checkout since the list was built. Build the list again, then pay what is left.' : null
}

/** Whether a payout has a stop whose share at checkout still needs a person's look: it can't be paid until then */
export async function unclearOn(db: ReturnType<typeof getAdminDB> | Tx, payoutId: string): Promise<boolean> {
  const r = await db.execute(sql`select 1 from payment_split s join payout_item i on i.booking_line_id = s.booking_line_id where i.payout_id = ${payoutId}::uuid and s.status = 'unclear' limit 1`)
  return r.rows.length > 0
}

export interface OpenShare { id: string, partner: string, bookingCode: string, label: string, onDate: string, amountPesewas: number, leftPesewas: number, reference: string, state: 'unclear' | 'ahead' | 'unearned', note: string | null }

/** Shares sent at checkout that no payout has counted yet: to check, paid ahead of the day, or for nothing in the end */
export async function openShares(orgId: string): Promise<OpenShare[]> {
  const r = await getAdminDB().execute(sql`
    select * from (
      select s.id, o.name as partner, b.code as booking_code, l.label, l.on_date::text as on_date, s.amount_pesewas, s.note, p.reference,
        s.amount_pesewas - coalesce((select sum(c.amount_pesewas) from payout_credit c where c.payment_split_id = s.id), 0)::int as left_pesewas,
        case when s.status = 'unclear' then 'unclear'
          when ${neverOwed} or exists (select 1 from payout_item i join payout po on po.id = i.payout_id where i.booking_line_id = s.booking_line_id and po.status = 'paid') then 'unearned'
          else 'ahead' end as state
      from payment_split s join booking_line l on l.id = s.booking_line_id join booking b on b.id = l.booking_id
        join organization o on o.id = s.partner_organization_id join payment p on p.id = s.payment_id
      where s.organization_id = ${orgId}::uuid and s.status in ('settled', 'unclear')
    ) x where x.left_pesewas > 0
    order by case x.state when 'unclear' then 0 when 'unearned' then 1 else 2 end, x.on_date, x.booking_code limit 200`)
  return (r.rows as Array<Record<string, unknown>>).map(x => ({
    id: String(x.id), partner: String(x.partner), bookingCode: String(x.booking_code), label: String(x.label), onDate: String(x.on_date),
    amountPesewas: Number(x.amount_pesewas), leftPesewas: Number(x.left_pesewas), reference: String(x.reference), state: x.state as OpenShare['state'], note: x.note == null ? null : String(x.note)
  }))
}

export type ShareOutcome = 'made' | 'not_made' | 'returned'

/**
 * A person's word on a share, after looking in Paystack: it was made, it was
 * never made, or it came back (Paystack took it from the partner's account on
 * a refund, or the partner returned it). Refused once a sent or paid payout
 * has counted it.
 */
export async function decideShare(orgId: string, id: string, o: { outcome: ShareOutcome, note: string, by: string }): Promise<{ ok: true } | { error: string, statusCode: number }> {
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    const [s] = await tx.select().from(paymentSplit).where(and(eq(paymentSplit.id, id), eq(paymentSplit.organizationId, orgId))).for('update').limit(1)
    if (!s) return { error: 'Not found', statusCode: 404 }
    const from = o.outcome === 'returned' ? ['settled'] : ['unclear']
    if (!from.includes(s.status)) return { error: o.outcome === 'returned' ? 'Only a share the partner has can be returned.' : 'This share is already settled.', statusCode: 409 }
    const [used] = (await tx.execute(sql`select p.code from payout_credit c join payout p on p.id = c.payout_id where c.payment_split_id = ${s.id}::uuid and p.status <> 'owed' limit 1`)).rows as { code: string }[]
    if (used) return { error: `Payout ${used.code} has already counted this share.`, statusCode: 409 }
    // Off any owed payout first: the next build counts it again if it still stands
    const freed = await tx.delete(payoutCredit).where(eq(payoutCredit.paymentSplitId, s.id)).returning({ payoutId: payoutCredit.payoutId })
    if (freed.length) await tx.update(payout).set({ splitPesewas: sql`(select coalesce(sum(amount_pesewas), 0) from payout_credit where payout_id = ${payout.id})` }).where(inArray(payout.id, freed.map(f => f.payoutId)))
    await tx.update(paymentSplit).set({ status: o.outcome === 'made' ? 'settled' : o.outcome, note: o.note, decidedBy: o.by, ...(o.outcome === 'made' ? { settledAt: new Date() } : {}) }).where(eq(paymentSplit.id, s.id))
    return { split: s }
  })
  if ('error' in out) return out as { error: string, statusCode: number }
  await logAuditEvent({ userId: o.by, category: 'payment', action: `split.${o.outcome}`, targetType: 'payment_split', targetId: id, details: JSON.stringify({ amountPesewas: out.split.amountPesewas, subaccount: out.split.subaccountRef, note: o.note }) })
  return { ok: true }
}

/** Shares partners have for a booking that then ended: Josh is told once each (the five-minute payments sweep). A guest's own late cancellation is owed to the partner, so it waits for the Monday list first */
export async function sweepUnearnedShares() {
  const rows = (await getAdminDB().execute(sql`
    select s.id, s.amount_pesewas, b.code, p.reference, o.name as partner
    from payment_split s join booking_line l on l.id = s.booking_line_id join booking b on b.id = l.booking_id
      join payment p on p.id = s.payment_id join organization o on o.id = s.partner_organization_id
    where s.status = 'settled' and ${neverOwed}
      and not (coalesce(b.cancel_reason, '') = 'guest' and b.cancelled_at > now() - interval '8 days')
      and not (l.swapped_at is not null and l.swapped_at > now() - interval '8 days')
      and not exists (select 1 from money_attention a where a.dedupe_key = 'split_unearned:' || s.id::text)
    limit 50`)).rows as Array<{ id: string, amount_pesewas: number, code: string, reference: string, partner: string }>
  for (const r of rows) {
    await raiseAttention({ kind: 'payout_problem', key: `split_unearned:${r.id}`, bookingCode: r.code, reference: r.reference, amountPesewas: Number(r.amount_pesewas), detail: `${r.partner} was paid its share of this booking at checkout, and the booking or stop has since ended. It comes off their next payout. If Paystack took it back from their account with the refund, or they returned it, say so on Payouts.` })
  }
  return rows.length
}
