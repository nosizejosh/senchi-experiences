import { and, between, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { affiliate, payout, tip, tipReward, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { TIP_EARNS, type TipEarns } from '../../shared/utils/tips'
import { TIP_RULES } from '../../shared/utils/tipRules'
import { atlasRefusal } from './atlas'
import type { FieldTx } from './prospects'
import { platformOrg } from './scoutAccess'
import { lockRewards } from './tips'

/**
 * Spotters' cash on the payout list (#1110, D508), as an affiliate's earnings
 * are (D228): the payee is an affiliate, so the tax number, the individuals'
 * rate (D216) and the year's threshold are the list's own. 82Brands owes it,
 * so its payouts are the platform organisation's, which no host's page shows:
 * System → Tips does. Off until Rewards in cash is on.
 */
/** Puts what was set down for cash on each payee's open payout. Called by every build of the list, under its lock, before withholding is worked out */
export async function addTipRewards(tx: FieldTx, o: { orgId: string | null, weekOf: string }): Promise<string[]> {
  const org = await platformOrg()
  if (o.orgId && o.orgId !== org.id) return []
  // Whatever else is on one of these stays counted: an affiliate's own earnings, when 82Brands is their host too
  const total = () => tx.execute(sql`update payout p set amount_pesewas = (select coalesce(sum(amount_pesewas), 0) from tip_reward where payout_id = p.id) + (select coalesce(sum(amount_pesewas), 0) from affiliate_earning where payout_id = p.id)
    where p.organization_id = ${org.id}::uuid and p.status = 'owed' and exists (select 1 from tip_reward r where r.payout_id = p.id)`)
  await lockRewards(tx, org.id)
  if ((await rulesNow(TIP_RULES)).cash !== 'on') {
    // Cash went off with some on a list nobody has paid: they come off it, and are trip credit at the next look. A payout left with nothing on it goes, or the affiliate's own earnings would join it below the smallest payout
    const off = (await tx.execute(sql`with open as (select id from payout where organization_id = ${org.id}::uuid and status = 'owed' order by id for update)
      update tip_reward r set state = case when s.forgotten_at is null then 'waiting' else 'lapsed' end, given_on = null, payout_id = null, updated_at = now() from tip_spotter s, tip_reward was, open
      where s.id = r.spotter_id and was.id = r.id and r.payout_id = open.id returning was.payout_id as id, r.tip_id as tip, r.what, r.amount_pesewas as n`)).rows as Array<{ id: string, tip: string, what: string, n: number }>
    for (const o of off) await trace({ action: 'tip.reward_unlisted', level: 'platform', subject: { type: 'tip', id: o.tip }, facts: { kind: o.what, amountPesewas: o.n } }, tx)
    for (const id of new Set(off.map(o => o.id))) await tx.execute(sql`update payout p set amount_pesewas = (select coalesce(sum(amount_pesewas), 0) from affiliate_earning where payout_id = p.id) where p.id = ${id}::uuid`)
    if (off.length) await tx.execute(sql`delete from payout p where p.id in (${sql.join([...new Set(off.map(o => o.id))].map(id => sql`${id}::uuid`), sql`, `)}) and p.status = 'owed' and not exists (select 1 from affiliate_earning where payout_id = p.id) and not exists (select 1 from tip_reward where payout_id = p.id) and not exists (select 1 from payout_item where payout_id = p.id)`)
    return []
  }
  const rows = await tx.select({ id: tipReward.id, payee: tipSpotter.payeeId }).from(tipReward).innerJoin(tipSpotter, eq(tipSpotter.id, tipReward.spotterId))
    .where(and(eq(tipReward.organizationId, org.id), eq(tipReward.state, 'cash'), isNull(tipReward.payoutId), sql`${tipSpotter.payeeId} is not null`)).for('update', { of: tipReward })
  const touched: string[] = []
  for (const [payee, mine] of Map.groupBy(rows, r => r.payee!)) {
    let [open] = await tx.select({ id: payout.id, code: payout.code }).from(payout).where(and(eq(payout.organizationId, org.id), eq(payout.affiliateId, payee), eq(payout.status, 'owed'))).for('update').limit(1)
    if (!open) {
      const [{ n }] = (await tx.execute(sql`select count(*)::int as n from payout where week_of = ${o.weekOf}::date`)).rows as [{ n: number }]
      ;[open] = await tx.insert(payout).values({ organizationId: org.id, affiliateId: payee, code: `PO-${o.weekOf.replaceAll('-', '')}-${String(n + 1).padStart(2, '0')}`, weekOf: o.weekOf }).returning({ id: payout.id, code: payout.code })
    }
    await tx.update(tipReward).set({ payoutId: open!.id }).where(inArray(tipReward.id, mine.map(r => r.id)))
    touched.push(open!.code)
  }
  await total()
  return touched
}

const rewardWords = (name: string, what: string) => `Tip: ${name}. ${TIP_EARNS[what as TipEarns]}`

/**
 * The rewards a payout pays an affiliate, for their monthly statement (#1374),
 * by the day each was given. By the payout's own payee, so a spotter paid as
 * somebody else since, or forgotten, changes no statement. One no list has
 * taken isn't there: until then it may still be trip credit (D508).
 */
export async function tipStatementRows(orgId: string | null, affiliateId: string, range: { from: string, to: string }) {
  return (await getAdminDB().select({ what: tipReward.what, name: tip.name, on: tipReward.givenOn, amountPesewas: tipReward.amountPesewas, payout: payout.code, status: payout.status, paidAt: payout.paidAt, method: payout.method, reference: payout.reference })
    .from(tipReward).innerJoin(tip, eq(tip.id, tipReward.tipId)).innerJoin(payout, eq(payout.id, tipReward.payoutId))
    .where(and(eq(payout.affiliateId, affiliateId), orgId ? eq(payout.organizationId, orgId) : undefined, between(tipReward.givenOn, range.from, range.to))).orderBy(tipReward.givenOn, tipReward.id))
    .map(({ what, name, on, ...r }) => ({ ...r, onDate: on!, label: rewardWords(name, what) }))
}

/** The rewards on one payout, as its lines */
export async function tipLines(payoutId: string) {
  return (await getAdminDB().select({ what: tipReward.what, name: tip.name, on: tipReward.givenOn, amountPesewas: tipReward.amountPesewas }).from(tipReward).innerJoin(tip, eq(tip.id, tipReward.tipId)).where(eq(tipReward.payoutId, payoutId)).orderBy(tipReward.givenOn))
    .map(r => ({ kind: 'tip', bookingCode: '', label: rewardWords(r.name, r.what), onDate: r.on!, units: 1, unitNetPesewas: r.amountPesewas, keepsPercent: 100, amountPesewas: r.amountPesewas, rateFromToday: false }))
}

/** Every payout with a reward on it, those to pay first, for System → Tips */
export async function tipPayouts() {
  const org = await platformOrg()
  const rows = await getAdminDB().select({ id: payout.id, code: payout.code, payee: affiliate.name, status: payout.status, duePesewas: payout.amountPesewas, withheldPesewas: payout.withheldPesewas, whtRateBp: payout.whtRateBp, reference: payout.reference, paidAt: payout.paidAt }).from(payout).innerJoin(affiliate, eq(affiliate.id, payout.affiliateId))
    .where(and(eq(payout.organizationId, org.id), sql`exists (select 1 from tip_reward r where r.payout_id = ${payout.id})`)).orderBy(sql`${payout.status} = 'paid'`, desc(payout.weekOf), payout.code).limit(100)
  return await Promise.all(rows.map(async r => ({ ...r, paidAt: r.paidAt?.toISOString() ?? null, toPayPesewas: r.duePesewas - r.withheldPesewas, lines: await tipLines(r.id) })))
}
/** A payout that is spotters' cash, while cash is on: anything else isn't this page's to pay */
export async function tipPayoutToPay(id: string): Promise<string> {
  if ((await rulesNow(TIP_RULES)).cash !== 'on') throw atlasRefusal(409, 'Rewards in cash are off, so nothing is paid here.')
  const org = await platformOrg()
  const [p] = await getAdminDB().select({ id: payout.id }).from(payout).where(and(eq(payout.id, id), eq(payout.organizationId, org.id), sql`exists (select 1 from tip_reward r where r.payout_id = ${payout.id})`)).limit(1)
  if (!p) throw atlasRefusal(404, 'No such payout')
  return org.id
}
