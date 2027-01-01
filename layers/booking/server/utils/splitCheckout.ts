import { and, eq, inArray, sql } from 'drizzle-orm'
import { paymentSplit, payout, payoutCredit } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { withholdingOn } from '../../../catalogue/shared/utils/tax'
import type { PartnerTier } from '../../../catalogue/shared/utils/cancellation'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import type { VerifyTransactionResult } from '../../../payments/server/utils/paystack'
import { accraDate, lineNetPesewas } from '../../shared/utils/payouts'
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

/**
 * The shares for the payment that completes a booking, worked out inside the
 * checkout's lock. None for a split or on-credit booking, a part payment,
 * or while any stop waits for an answer (its no refunds the whole booking).
 */
export async function planShares(tx: Tx, b: { id: string, organizationId: string, split: unknown, onCreditAt: Date | null }, o: { chargePesewas: number, completes: boolean }): Promise<SplitShare[]> {
  if (!o.completes || b.split || b.onCreditAt) return []
  const service = usePayoutService()
  if (!service.enabled || service.resolveProvider('GH') !== 'paystack') return []
  if ((await rulesNow(PARTNER_PAYOUT_RULES)).splitAtCheckout !== 'on') return []
  const rows = (await tx.execute(sql`
    select l.id, l.supplier_organization_id as partner_id, l.organization_id as host_id, l.status, l.on_date::text as on_date, l.units, l.unit_net_pesewas, l.net_pesewas, l.partner_terms, l.swapped_at,
      case when pp.payout_usable_from is null or pp.payout_usable_from <= now() then pp.payout_subaccount_ref end as subaccount,
      -- An earlier checkout's link may still be paid, so its share counts too: this stop then waits for the list, never goes out twice
      (exists (select 1 from payment_split s join payment p on p.id = s.payment_id where s.booking_line_id = l.id and (s.status in ('settled', 'unclear') or (s.status = 'pending' and p.status in ('initialized', 'success', 'mismatch')))) or exists (select 1 from payout_item i where i.booking_line_id = l.id)) as already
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
    netPesewas: r.net_pesewas == null ? null : Number(r.net_pesewas),
    partnerTerms: (r.partner_terms ?? null) as PartnerTier[] | null,
    swapped: r.swapped_at != null,
    alreadySplit: Boolean(r.already)
  }))
  const wht = (await getTaxSettings()).settings.withholding
  // What each partner has had this year, plus the shares before this one, decides whether tax is withheld (D216)
  const years = new Map<string, number>()
  const shares: SplitShare[] = []
  for (const l of splittable(lines, accraDate())) {
    const subaccount = subaccounts.get(l.id)
    if (!subaccount) continue
    const partnerId = l.partnerId!
    if (!years.has(partnerId)) years.set(partnerId, await payeeYear(tx, { partnerId }) + await sharedAhead(tx, partnerId))
    const due = lineNetPesewas(l)!
    if (due <= 0) continue
    const w = withholdingOn(due, { partnerId }, years.get(partnerId)!, wht)
    years.set(partnerId, years.get(partnerId)! + due)
    shares.push({ lineId: l.id, partnerId, subaccount, amountPesewas: w.paidPesewas })
  }
  return shares.length ? fitShares(shares, o.chargePesewas, feeRate(await rulesNow(PAYSTACK_RULES))) : []
}

/** What a partner had at checkout and no paid payout holds yet, before tax: it counts towards the year's withholding threshold too */
async function sharedAhead(tx: Tx, partnerId: string): Promise<number> {
  const [r] = (await tx.execute(sql`
    select coalesce(sum(coalesce(l.net_pesewas, l.units * l.unit_net_pesewas)), 0)::int as n from payment_split s join booking_line l on l.id = s.booking_line_id
    where s.partner_organization_id = ${partnerId}::uuid and s.status in ('settled', 'unclear') and s.created_at >= date_trunc('year', now())
      and not exists (select 1 from payout_item i join payout p on p.id = i.payout_id where i.booking_line_id = l.id and p.status = 'paid')`)).rows as { n: number }[]
  return Number(r?.n ?? 0)
}

/** Paystack wouldn't split this payment: the guest pays all of it to us, and the partner is paid from the list */
export async function dropShares(tx: Tx, paymentId: string) {
  await tx.delete(paymentSplit).where(eq(paymentSplit.paymentId, paymentId))
}

export async function keepShares(tx: Tx, orgId: string, paymentId: string, shares: SplitShare[]) {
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
    const mine = and(eq(paymentSplit.paymentId, paymentId), eq(paymentSplit.subaccountRef, a.subaccount), eq(paymentSplit.status, 'pending'))
    const { done, extra } = await db.transaction(async (tx) => {
      // The payouts these stops are on, locked: Mark paid and Pay now take the same lock, so one of the two always sees the other
      const on = (await tx.execute(sql`
        select p.code, p.status from payout p where p.id in (select i.payout_id from payout_item i join payment_split s on s.booking_line_id = i.booking_line_id where s.payment_id = ${paymentId}::uuid and s.subaccount_ref = ${a.subaccount} and s.status = 'pending')
        order by p.id for update`)).rows as { code: string, status: string }[]
      // Another payment's share for the same stop went out before this one
      const [twice] = (await tx.execute(sql`
        select 1 from payment_split s join payment_split o on o.booking_line_id = s.booking_line_id and o.id <> s.id and o.status = 'settled'
        where s.payment_id = ${paymentId}::uuid and s.subaccount_ref = ${a.subaccount} and s.status = 'pending' limit 1`)).rows
      const done = await tx.update(paymentSplit).set({ status: ok ? 'settled' : 'unclear', note, settledAt: ok ? new Date() : null }).where(mine).returning({ id: paymentSplit.id })
      const gone = on.filter(p => !['owed', 'failed'].includes(p.status)).map(p => p.code)
      return { done, extra: ok && (gone.length ? `its payout ${gone.join(', ')} was already sent or paid` : twice ? 'another payment had already sent it' : null) }
    })
    if (!done.length) continue
    if (extra) await raiseAttention({ kind: 'payout_problem', key: `split_twice:${paymentId}:${a.subaccount}`, bookingCode: o.bookingCode, reference: o.reference, amountPesewas: a.share, detail: `A partner may have been paid twice: its share of this payment went to it at checkout, but ${extra}. It comes off their next payout. If they return it, say so on Payouts.` })
    await trace({ action: ok ? 'split.settled' : 'split.unclear', subject: { type: 'payment', id: o.reference }, outcome: ok ? 'success' : 'failure', facts: { amountPesewas: a.share, note } })
    if (!ok) await raiseAttention({ kind: 'payout_problem', key: `split_unclear:${paymentId}:${a.subaccount}`, bookingCode: o.bookingCode, reference: o.reference, amountPesewas: a.share, detail: `A partner's share of this payment should have gone to it at checkout, but ${note}. Its payout waits until you check the payment in Paystack and say so on Payouts.` })
  }
}

/** Still to pay: a build works these out again, and only these can be paid */
const OPEN = ['owed', 'failed']

async function lastSettled(tx: Tx, ids: string[]): Promise<Date> {
  const rows = await tx.select({ at: paymentSplit.settledAt }).from(paymentSplit).where(inArray(paymentSplit.id, ids))
  return new Date(Math.max(...rows.map(r => r.at?.getTime() ?? 0)) || Date.now())
}

/** A stop that will never be owed: said no to, swapped or cancelled, or on a booking that ended, and on no payout */
const neverOwed = sql`(not exists (select 1 from payout_item i where i.booking_line_id = s.booking_line_id)
  and (l.status in ('cancelled', 'declined') or b.status in ('cancelled', 'refunded', 'expired')))`

/** …except a guest's own late cancellation or a stop swapped for the weather: the partner keeps it, and the next Monday list says so. Eight days covers one Monday */
const keptFromGuest = sql`((coalesce(b.cancel_reason, '') = 'guest' and b.cancelled_at > now() - interval '8 days') or (l.swapped_at is not null and l.swapped_at > now() - interval '8 days'))`

/**
 * Counts what the partner already has against one payout still to pay (owed, or
 * failed and owed again), inside the
 * list's lock: first the shares of its own stops, then shares that were for
 * nothing in the end (a refunded booking, or a stop paid for twice). A share
 * for a trip still to come is never taken off another trip's payout. A payout
 * wholly covered is paid: nothing is left to send.
 */
export async function creditPayout(tx: Tx, payoutId: string) {
  const [p] = await tx.select().from(payout).where(and(eq(payout.id, payoutId), inArray(payout.status, OPEN))).for('update').limit(1)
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
  await tx.update(payout).set({ splitPesewas }).where(eq(payout.id, p.id))
  const whole = splitPesewas > 0 && splitPesewas === p.amountPesewas - p.withheldPesewas && !(await blockedOn(tx, p.id))
  // Paid on the day the last of it reached the partner, so the year and the month it is taxed in are right (D216)
  const paidAt = whole ? await lastSettled(tx, take.map(t => t.id)) : null
  if (paidAt) await tx.update(payout).set({ status: 'paid', method: null, reference: 'At checkout', transferCode: null, paidAt, paidBy: null, failure: null }).where(eq(payout.id, p.id))
  return whole ? p.code : null
}

/**
 * Why a payout can't be paid yet (#67): a share one of its stops had at
 * checkout is unclear, still being settled, or settled since the list was
 * built. Asked inside the lock that pays it.
 */
export async function blockedOn(db: ReturnType<typeof getAdminDB> | Tx, payoutId: string): Promise<string | null> {
  const [r] = (await db.execute(sql`
    select bool_or(s.status = 'unclear') as unclear,
      bool_or((s.status = 'pending' and p.status in ('success', 'mismatch')) or (s.status = 'settled'
        and s.amount_pesewas > coalesce((select sum(c.amount_pesewas) from payout_credit c where c.payment_split_id = s.id), 0)
        and po.split_pesewas < po.amount_pesewas - po.withheld_pesewas)) as newer
    from payment_split s join payment p on p.id = s.payment_id join payout_item i on i.booking_line_id = s.booking_line_id join payout po on po.id = i.payout_id
    where i.payout_id = ${payoutId}::uuid`)).rows as { unclear: boolean | null, newer: boolean | null }[]
  if (r?.unclear) return 'A share of this payout may have gone to the partner at checkout. Check it under Paid at checkout first.'
  return r?.newer ? 'The partner had part of this at checkout since the list was built. Build the list again, then pay what is left.' : null
}

export interface OpenShare { id: string, partner: string, bookingCode: string, label: string, onDate: string, amountPesewas: number, leftPesewas: number, reference: string, state: 'unclear' | 'ahead' | 'kept' | 'unearned', note: string | null }

/** Shares sent at checkout that no payout has counted yet: to check, paid ahead of the day, or for nothing in the end */
export async function openShares(of: { hostId: string } | { partnerId: string }): Promise<OpenShare[]> {
  const whose = 'hostId' in of ? sql`s.organization_id = ${of.hostId}::uuid` : sql`s.partner_organization_id = ${of.partnerId}::uuid`
  const r = await getAdminDB().execute(sql`
    select * from (
      select s.id, o.name as partner, b.code as booking_code, l.label, l.on_date::text as on_date, s.amount_pesewas, s.note, p.reference,
        s.amount_pesewas - coalesce((select sum(c.amount_pesewas) from payout_credit c where c.payment_split_id = s.id), 0)::int as left_pesewas,
        case when s.status = 'unclear' then 'unclear'
          when ${neverOwed} and ${keptFromGuest} then 'kept'
          when ${neverOwed} or exists (select 1 from payout_item i join payout po on po.id = i.payout_id where i.booking_line_id = s.booking_line_id and po.status = 'paid') then 'unearned'
          else 'ahead' end as state
      from payment_split s join booking_line l on l.id = s.booking_line_id join booking b on b.id = l.booking_id
        join organization o on o.id = s.partner_organization_id join payment p on p.id = s.payment_id
      where ${whose} and s.status in ('settled', 'unclear')
    ) x where x.left_pesewas > 0
    order by case x.state when 'unclear' then 0 when 'unearned' then 1 else 2 end, x.on_date, x.booking_code limit 200`)
  return (r.rows as Array<Record<string, unknown>>).map(x => ({
    id: String(x.id), partner: String(x.partner), bookingCode: String(x.booking_code), label: String(x.label), onDate: String(x.on_date),
    amountPesewas: Number(x.amount_pesewas), leftPesewas: Number(x.left_pesewas), reference: String(x.reference), state: x.state as OpenShare['state'], note: x.note == null ? null : String(x.note)
  }))
}

export type ShareOutcome = 'made' | 'not_made' | 'returned'

/**
 * A person's word on a share, after looking in Paystack: it reached the
 * partner (and how much of it did), it was never made, or it came back
 * (Paystack took it from the partner's account on a refund, or the partner
 * returned it). What a sent or paid payout has already counted stands; only
 * the rest can come back.
 */
export async function decideShare(orgId: string, id: string, o: { outcome: ShareOutcome, amountPesewas?: number, note: string, by: string }): Promise<{ ok: true } | { error: string, statusCode: number }> {
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)
    // Payouts first, then the share: the order settling takes them in
    await tx.execute(sql`select id from payout where id in (select payout_id from payout_credit where payment_split_id = ${id}::uuid) order by id for update`)
    const [s] = await tx.select().from(paymentSplit).where(and(eq(paymentSplit.id, id), eq(paymentSplit.organizationId, orgId))).for('update').limit(1)
    if (!s) return { error: 'Not found', statusCode: 404 }
    if (s.status !== (o.outcome === 'returned' ? 'settled' : 'unclear')) return { error: o.outcome === 'returned' ? 'Only a share the partner has can be returned.' : 'This share is already settled.', statusCode: 409 }
    if (o.outcome === 'made' && (!o.amountPesewas || o.amountPesewas > s.amountPesewas)) return { error: 'Give the amount that reached the partner, up to the share we asked for.', statusCode: 400 }
    // Off any payout still to pay: the next build counts it again if it still stands
    const freed = await tx.delete(payoutCredit).where(and(eq(payoutCredit.paymentSplitId, s.id), sql`${payoutCredit.payoutId} in (select id from payout where status in ('owed', 'failed'))`)).returning({ payoutId: payoutCredit.payoutId })
    if (freed.length) await tx.update(payout).set({ splitPesewas: sql`(select coalesce(sum(amount_pesewas), 0) from payout_credit where payout_id = ${payout.id})` }).where(inArray(payout.id, freed.map(f => f.payoutId)))
    const [{ counted }] = (await tx.execute(sql`select coalesce(sum(amount_pesewas), 0)::int as counted from payout_credit where payment_split_id = ${s.id}::uuid`)).rows as { counted: number }[]
    if (o.outcome === 'returned' && counted >= s.amountPesewas) return { error: 'A sent or paid payout has already counted all of this share.', statusCode: 409 }
    const next = o.outcome === 'made'
      ? { status: 'settled', amountPesewas: o.amountPesewas!, settledAt: new Date() }
      : o.outcome === 'returned' && counted > 0 ? { amountPesewas: counted } : { status: o.outcome }
    await tx.update(paymentSplit).set({ ...next, note: o.note, decidedBy: o.by }).where(eq(paymentSplit.id, s.id))
    return { was: s.amountPesewas, now: o.outcome === 'made' ? o.amountPesewas! : o.outcome === 'returned' ? counted : 0 }
  })
  if ('error' in out) return out as { error: string, statusCode: number }
  await trace({ action: `split.${o.outcome}`, userId: o.by, subject: { type: 'payment_split', id }, facts: { sharePesewas: out.was, countsPesewas: out.now, note: o.note } })
  return { ok: true }
}

/** Shares partners have for a booking that then ended: Josh is told once each (the five-minute payments sweep). A guest's own late cancellation is owed to the partner, so it waits for the Monday list first */
export async function sweepUnearnedShares() {
  const rows = (await getAdminDB().execute(sql`
    select s.id, s.amount_pesewas, b.code, p.reference, o.name as partner
    from payment_split s join booking_line l on l.id = s.booking_line_id join booking b on b.id = l.booking_id
      join payment p on p.id = s.payment_id join organization o on o.id = s.partner_organization_id
    where s.status = 'settled' and ${neverOwed}
      and not ${keptFromGuest}
      and not exists (select 1 from money_attention a where a.dedupe_key = 'split_unearned:' || s.id::text)
    limit 50`)).rows as Array<{ id: string, amount_pesewas: number, code: string, reference: string, partner: string }>
  for (const r of rows) {
    await raiseAttention({ kind: 'payout_problem', key: `split_unearned:${r.id}`, bookingCode: r.code, reference: r.reference, amountPesewas: Number(r.amount_pesewas), detail: `${r.partner} was paid its share of this booking at checkout, and the booking or stop has since ended. It comes off their next payout. If Paystack took it back from their account with the refund, or they returned it, say so on Payouts.` })
  }
  return rows.length
}
