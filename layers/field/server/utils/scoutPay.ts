import { and, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { affiliate, fieldVerify, scoutPayLine, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesEras } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { KEPT_NOTHING, REFUND_ON_ITS_WAY, REFUND_STILL_OWED } from '../../../booking/server/utils/referrals'
import type { RuleEra } from '../../../shared/shared/utils/ruleSettings'
import { firstBookingEarns, monthsEarned, nextMonth, payOn, type ScoutPayKind } from '../../shared/utils/scoutPay'
import { SCOUT_PAY_RULES, type ScoutPayRules } from '../../shared/utils/scoutPayRules'
import { sameBusiness } from './atlas'
import { platformOrg } from './scoutAccess'
import type { FieldTx } from './prospects'

/**
 * A scout's pay, worked out from the records (#1107, D503): a line for each
 * thing that earned it, made once and never changed. Off by default; what was
 * earned while it was off is never worked out later, because it was paid by
 * hand; what was earned while it was on still is, however it stands now. Moves no money: the payout list takes the lines, and a sys-admin pays
 * it. docs/code/91-scout-pay-and-signing.md
 */
export const SCOUT_PAY_QUEUE = 'field.scout-pay'
type Eras = RuleEra<ScoutPayRules>[]
type Line = typeof scoutPayLine.$inferInsert

/** Read before any transaction, as every setting here is (docs/code/74-scouts.md) */
export const scoutPayEras = (): Promise<Eras> => rulesEras(SCOUT_PAY_RULES)
/** Was it ever on? Switched off, what was earned before that is still owed: each line asks `payOn()` for its own moment */
export const scoutPayEver = (eras: Eras) => eras.some(e => e.rules.pay === 'on')

/**
 * Scouts' rows among the affiliates (D228), so a payout, its transfer and its
 * tax are the ones affiliates have. Never on a link and never earning a share.
 */
async function payees(tx: FieldTx, scouts: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(scouts)]
  if (!ids.length) return new Map()
  const people = await tx.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, ids))
  if (people.length) await tx.insert(affiliate).values(people.map(p => ({ slug: `s-${p.id}`, name: p.name, scoutId: p.id, active: false }))).onConflictDoNothing()
  // Somebody who changed their name since is paid, and on the statement, by the one they have now
  if (people.length) await tx.execute(sql`update affiliate a set name = u.name from "user" u where u.id = a.scout_id and a.name <> u.name and ${inArray(sql`u.id`, ids)}`)
  return new Map((await tx.select({ id: affiliate.id, scoutId: affiliate.scoutId }).from(affiliate).where(inArray(affiliate.scoutId, ids))).map(a => [a.scoutId!, a.id]))
}

/** The fee for each partner, once its check passed (`earnFee()`, D456) */
async function fees(tx: FieldTx, orgId: string, eras: Eras) {
  const rows = await tx.select({ id: fieldVerify.id, prospectId: fieldVerify.prospectId, scoutId: fieldVerify.scoutId, at: fieldVerify.feeEarnedAt }).from(fieldVerify)
    .where(and(eq(fieldVerify.organizationId, orgId), isNotNull(fieldVerify.feeEarnedAt), isNotNull(fieldVerify.scoutId), sql`not exists (select 1 from scout_pay_line l where l.verify_id = ${fieldVerify.id} and l.kind = 'partner')`))
  // By the moment, not the day: a fee earned in the morning pay went on in the afternoon was paid by hand
  return rows.flatMap((r) => {
    const amountPesewas = payOn(eras, r.at!)?.partnerPesewas ?? 0
    return amountPesewas > 0 ? [{ scoutId: r.scoutId!, kind: 'partner' as const, onDate: r.at!.toISOString().slice(0, 10), amountPesewas, verifyId: r.id, prospectId: r.prospectId }] : []
  })
}

/** Each scout's days in the field: one they logged a visit or added a prospect on, by the phone's own clock */
async function fieldDays(tx: FieldTx, orgId: string, from: string): Promise<Map<string, Set<string>>> {
  const rows = (await tx.execute(sql`
    select scout_id, day::text as day from (
      select scout_id, (visited_at at time zone 'UTC')::date as day from field_visit where organization_id = ${orgId}::uuid
      union select scout_id, (found_at at time zone 'UTC')::date from field_prospect where organization_id = ${orgId}::uuid) d
    where scout_id is not null and day >= ${from}::date`)).rows as { scout_id: string, day: string }[]
  const by = new Map<string, Set<string>>()
  for (const r of rows) (by.get(r.scout_id) ?? by.set(r.scout_id, new Set()).get(r.scout_id)!).add(r.day)
  return by
}

async function months(tx: FieldTx, orgId: string, eras: Eras, today: string) {
  const since = eras.find(e => e.rules.pay === 'on')?.from
  // Nothing says when it went on: nothing to count from
  if (!since) return []
  return [...await fieldDays(tx, orgId, since.toISOString().slice(0, 10))].flatMap(([scoutId, days]) => monthsEarned(days, eras, today).map(m => ({ scoutId, ...m })))
}

/**
 * The first booking a partner completed: every day of it over, paid, and its
 * money kept (as an affiliate's, D171, D342), with a stop of theirs that stood.
 * While a refund on it isn't settled nobody knows which is the first: null, and
 * it is asked again the next night.
 */
async function firstCompleted(tx: FieldTx, partnerId: string, today: string): Promise<{ code: string, doneOn: string } | null> {
  const [b] = (await tx.execute(sql`
    select b.code, max(d.on_date)::text as done, (${REFUND_ON_ITS_WAY} or ${REFUND_STILL_OWED}) as unsettled from booking b join booking_line d on d.booking_id = b.id
    where b.status in ('paid', 'completed') and exists (select 1 from booking_line l where l.booking_id = b.id and l.supplier_organization_id = ${partnerId}::uuid and l.status in ('held', 'accepted', 'quoted'))
      and not ${KEPT_NOTHING}
    group by b.id having max(d.on_date) < ${today}::date order by max(d.on_date), b.created_at, b.id limit 1`)).rows as { code: string, done: string, unsettled: boolean }[]
  return b && !b.unsettled ? { code: b.code, doneOn: b.done } : null
}

/** The day a partner's product is first seen on sale, which the catalogue doesn't keep. Every night, on or off, so pay switched on later doesn't start anybody's days again */
const seeOnSale = (tx: FieldTx, orgId: string) => tx.execute(sql`update field_verify v set live_at = now() from product p where p.id = v.product_id and v.organization_id = ${orgId}::uuid and v.live_at is null and p.status = 'published'`)

/** The bonus for a partner's first completed booking, to whoever earned the fee for that business */
async function firstBookings(tx: FieldTx, orgId: string, eras: Eras, today: string) {
  const sold = (await tx.execute(sql`
    select v.prospect_id, v.live_at, a.partner_organization_id as partner_id from field_verify v join product p on p.id = v.product_id join partnership a on a.id = p.partnership_id
    where v.organization_id = ${orgId}::uuid and v.live_at is not null
      and not exists (select 1 from scout_pay_line l where l.kind = 'first_booking' and l.partner_organization_id = a.partner_organization_id)
    order by v.live_at, v.id`)).rows as { prospect_id: string, live_at: Date | string, partner_id: string }[]
  const out: Array<{ scoutId: string, kind: 'first_booking', onDate: string, amountPesewas: number, verifyId: string, prospectId: string, partnerOrganizationId: string, bookingCode: string }> = []
  for (const partnerId of new Set(sold.map(s => s.partner_id))) {
    const first = await firstCompleted(tx, partnerId, today)
    if (!first) continue
    // The partner's first product on sale starts the days, whichever scout's it was
    const mine = sold.filter(s => s.partner_id === partnerId)
    const liveOn = new Date(mine[0]!.live_at).toISOString().slice(0, 10)
    const ids = new Set<string>()
    for (const s of mine) for (const id of await sameBusiness(tx, orgId, s.prospect_id)) ids.add(id)
    const [fee] = await tx.select({ id: fieldVerify.id, prospectId: fieldVerify.prospectId, scoutId: fieldVerify.scoutId, at: fieldVerify.feeEarnedAt }).from(fieldVerify)
      .where(and(inArray(fieldVerify.prospectId, [...ids]), isNotNull(fieldVerify.feeEarnedAt), isNotNull(fieldVerify.scoutId), sql`not exists (select 1 from scout_pay_line f join scout_pay_line t on t.takes_back_id = f.id where f.verify_id = ${fieldVerify.id})`))
      .orderBy(fieldVerify.feeEarnedAt, fieldVerify.id).limit(1)
    if (!fee) continue
    const amountPesewas = firstBookingEarns({ doneOn: first.doneOn, feeOn: fee.at!.toISOString().slice(0, 10), liveOn }, eras)
    if (amountPesewas > 0) out.push({ scoutId: fee.scoutId!, kind: 'first_booking', onDate: first.doneOn, amountPesewas, verifyId: fee.id, prospectId: fee.prospectId, partnerOrganizationId: partnerId, bookingCode: first.code })
  }
  return out
}

/** Works out every line not made yet, under the payout list's lock, which the caller holds: a second run finds nothing */
export async function workOutScoutPay(tx: FieldTx, orgId: string, eras: Eras, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  await seeOnSale(tx, orgId)
  if (!scoutPayEver(eras)) return 0
  const earned = [...await fees(tx, orgId, eras), ...await months(tx, orgId, eras, today), ...await firstBookings(tx, orgId, eras, today)]
  if (!earned.length) return 0
  const to = await payees(tx, earned.map(e => e.scoutId))
  // Somebody deleted meanwhile has no row to pay
  const lines = earned.flatMap(({ scoutId, ...e }): Line[] => to.has(scoutId) ? [{ ...e, organizationId: orgId, affiliateId: to.get(scoutId)! }] : [])
  const made = lines.length ? await tx.insert(scoutPayLine).values(lines).onConflictDoNothing().returning({ kind: scoutPayLine.kind, amount: scoutPayLine.amountPesewas }) : []
  if (made.length) await trace({ action: 'scout_pay.worked_out', facts: { items: made.length, amountPesewas: made.reduce((n, l) => n + l.amount, 0) } }, tx)
  return made.length
}

/** Every night, before businesses past their time are cleared, so what a scout earned for one is written down first */
export async function runScoutPay(today?: string) {
  const eras = await scoutPayEras()
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    await lockPayoutList(tx)
    return await workOutScoutPay(tx, org.id, eras, today)
  })
}

/**
 * Before somebody's account goes (`removeUserAccount()`): what they earned is
 * written down while the records still say whose it was. True when this month
 * already has the days that earn its base, which would go with them.
 */
export async function scoutPayBeforeRemoval(userId: string, today = new Date().toISOString().slice(0, 10)): Promise<boolean> {
  const org = await platformOrg()
  const eras = await scoutPayEras()
  if (!scoutPayEver(eras)) return false
  await runScoutPay(today)
  const days = await getAdminDB().transaction(tx => fieldDays(tx, org.id, `${today.slice(0, 7)}-01`))
  return monthsEarned(days.get(userId) ?? [], eras, nextMonth(today)).length > 0
}

/** The payout list's own lock (`lockList()` in layers/booking/server/utils/payoutList.ts, which reads this file) */
export const lockPayoutList = (tx: Pick<FieldTx, 'execute'>) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('payouts.build'))`)

/** Fees are earned (`earnFee()`), and one taken back is undone (#1332), one at a time, so two for one business never both stand. The last lock either takes: after the payout list's, or a business's row */
export const lockFees = (tx: Pick<FieldTx, 'execute'>, orgId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`field_fee:${orgId}`}))`)

/**
 * Why a fee taken back can't stand again beside what there is (D504, D537):
 * another one stands for the same business, whichever came first, or the
 * business was cleared, and nothing is left to tell by. Null when it can. The
 * page asks this too, so Undo isn't offered where it would be refused.
 */
export async function whyNotStand(tx: Parameters<typeof sameBusiness>[0], orgId: string, fee: { verifyId: string | null, prospectId: string | null }): Promise<string | null> {
  if (!fee.prospectId) return 'The business was cleared, so nothing says whether its fee was earned again. Pay the scout back by hand.'
  const another = (await tx.select({ id: fieldVerify.id }).from(fieldVerify).where(and(
    inArray(fieldVerify.prospectId, await sameBusiness(tx, orgId, fee.prospectId)), isNotNull(fieldVerify.feeEarnedAt), fee.verifyId ? ne(fieldVerify.id, fee.verifyId) : undefined,
    sql`not exists (select 1 from scout_pay_line f join scout_pay_line b on b.takes_back_id = f.id where f.verify_id = ${fieldVerify.id})`)).limit(1)).length > 0
  return another ? 'Another fee stands for this business, so this one stays taken back. If that is the wrong one, take it back first.' : null
}

export interface WaitingLine { id: string, affiliateId: string, kind: ScoutPayKind, amountPesewas: number }
/** Lines on no payout yet, the oldest first */
export async function waitingScoutPay(tx: FieldTx, orgId: string): Promise<WaitingLine[]> {
  return await tx.select({ id: scoutPayLine.id, affiliateId: scoutPayLine.affiliateId, kind: scoutPayLine.kind, amountPesewas: scoutPayLine.amountPesewas }).from(scoutPayLine)
    .where(and(eq(scoutPayLine.organizationId, orgId), isNull(scoutPayLine.payoutId))).orderBy(scoutPayLine.onDate, scoutPayLine.createdAt, scoutPayLine.id).for('update') as WaitingLine[]
}

/** Puts lines on a payout still to pay (one whose transfer failed is owed again), and makes it come to what is on it. Its tax is worked out again by whoever calls */
export async function putScoutPayOn(tx: FieldTx, payoutId: string, ids: string[]) {
  if (ids.length) await tx.update(scoutPayLine).set({ payoutId }).where(and(inArray(scoutPayLine.id, ids), isNull(scoutPayLine.payoutId)))
  await tx.execute(sql`update payout set withheld_pesewas = 0, amount_pesewas = (select coalesce(sum(amount_pesewas), 0) from scout_pay_line where payout_id = ${payoutId}::uuid) where id = ${payoutId}::uuid and status in ('owed', 'failed')`)
}
