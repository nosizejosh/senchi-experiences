import { desc, eq, inArray, sql, type SQL } from 'drizzle-orm'
import { affiliate, fieldProspect, organization, payout, scoutPayLine } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { clawBackUntil, payLineWords, type ClawBackWhy, type ScoutPayKind } from '../../shared/utils/scoutPay'
import { SCOUT_PAY_RULES } from '../../shared/utils/scoutPayRules'
import { platformOrg } from './scoutAccess'
import { whyNotStand } from './scoutPay'

/** Reading scouts' pay (#1107, D503): sys-admins only, and every route asks first */
export interface ScoutPayLineView { id: string, affiliateId: string, kind: ScoutPayKind, onDate: string, amountPesewas: number, words: string, bookingCode: string | null, /** The payout it is on, and where that stands */ payout: string | null, payoutStatus: string | null, paidOn: string | null, method: string | null, reference: string | null, takenBack: boolean }

/** Lines with what earned them in words, the newest first. The partner is named by their organisation's name now, else as the scout wrote it, until the business is cleared (D442) */
export async function scoutPayLines(where: SQL | undefined, limit = 2000): Promise<ScoutPayLineView[]> {
  const rows = await getAdminDB().select({
    l: scoutPayLine, org: organization.name, prospect: fieldProspect.name, payout: payout.code, status: payout.status, paidAt: payout.paidAt, method: payout.method, reference: payout.reference,
    takenBack: sql<boolean>`exists (select 1 from scout_pay_line b where b.takes_back_id = ${scoutPayLine.id})`
  }).from(scoutPayLine).leftJoin(organization, eq(organization.id, scoutPayLine.partnerOrganizationId)).leftJoin(fieldProspect, eq(fieldProspect.id, scoutPayLine.prospectId)).leftJoin(payout, eq(payout.id, scoutPayLine.payoutId))
    .where(where).orderBy(desc(scoutPayLine.onDate), desc(scoutPayLine.createdAt), desc(scoutPayLine.id)).limit(limit)
  return rows.map(({ l, ...r }) => ({
    id: l.id, affiliateId: l.affiliateId, kind: l.kind as ScoutPayKind, onDate: l.onDate, amountPesewas: l.amountPesewas, bookingCode: l.bookingCode,
    words: payLineWords({ kind: l.kind as ScoutPayKind, onDate: l.onDate, fieldDays: l.fieldDays, who: r.org ?? r.prospect, why: l.why as ClawBackWhy | null }),
    payout: r.payout, payoutStatus: r.status, paidOn: r.status === 'paid' && r.paidAt ? r.paidAt.toISOString().slice(0, 10) : null, method: r.status === 'paid' ? r.method : null, reference: r.status === 'paid' ? r.reference : null, takenBack: r.takenBack
  }))
}

const LINES_SHOWN = 60

/** System → Scouts' pay: each scout, what they are owed, and what earned it */
export async function scoutPayOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const rules = await rulesNow(SCOUT_PAY_RULES)
  const today = new Date().toISOString().slice(0, 10)
  const people = await db.select({ id: affiliate.id, name: affiliate.name, hasAccount: sql<boolean>`${affiliate.payoutRecipientRef} is not null`}).from(affiliate)
    .where(sql`exists (select 1 from scout_pay_line l where l.affiliate_id = ${affiliate.id})`).orderBy(affiliate.name)
  // Added up by the database, over every line there is: only what is shown stops at the newest
  const sums = new Map(((await db.execute(sql`
    select l.affiliate_id as id, count(*)::int as n, count(*) filter (where l.kind = 'claw_back')::int as back,
      coalesce(sum(l.amount_pesewas) filter (where l.payout_id is null), 0)::bigint as waiting, coalesce(sum(l.amount_pesewas) filter (where p.status <> 'paid'), 0)::bigint as listed, coalesce(sum(l.amount_pesewas) filter (where p.status = 'paid'), 0)::bigint as paid
    from scout_pay_line l left join payout p on p.id = l.payout_id where l.organization_id = ${org.id}::uuid group by l.affiliate_id`)).rows as Record<'id' | 'n' | 'back' | 'waiting' | 'listed' | 'paid', string>[]).map(r => [r.id, r]))
  const newest = new Map<string, ScoutPayLineView[]>()
  for (const p of people) newest.set(p.id, await scoutPayLines(eq(scoutPayLine.affiliateId, p.id), LINES_SHOWN))
  // Fees taken back that can be undone (#1332): on no payout or on one still to pay, and nothing says no
  const open = [...newest.values()].flat().filter(l => l.kind === 'claw_back' && (!l.payoutStatus || ['owed', 'failed'].includes(l.payoutStatus))).map(l => l.id)
  const undoable = new Set<string>()
  for (const l of open.length ? await db.select({ id: scoutPayLine.id, verifyId: scoutPayLine.verifyId, prospectId: scoutPayLine.prospectId }).from(scoutPayLine).where(inArray(scoutPayLine.id, open)) : []) if (!await whyNotStand(db, org.id, l)) undoable.add(l.id)
  return {
    slug: org.slug!, on: rules.pay === 'on', transfersOn: usePayoutService().enabled,
    people: people.map((p) => {
      const s = sums.get(p.id)!
      return {
        ...p, waitingPesewas: Number(s.waiting), onListPesewas: Number(s.listed), paidPesewas: Number(s.paid),
        /** Fees taken back, ever */
        takenBack: Number(s.back), more: Number(s.n) > LINES_SHOWN,
        lines: newest.get(p.id)!.map(l => ({ ...l, /** Until when this fee can be taken back; null when it can't be */ until: l.kind === 'partner' && !l.takenBack && clawBackUntil(l.onDate, rules.clawBackDays) >= today ? clawBackUntil(l.onDate, rules.clawBackDays) : null, /** A fee taken back that can be undone */ undo: undoable.has(l.id) }))
      }
    })
  }
}
export type ScoutPayOffice = Awaited<ReturnType<typeof scoutPayOffice>>
