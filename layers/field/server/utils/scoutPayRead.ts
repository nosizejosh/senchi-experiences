import { desc, eq, sql, type SQL } from 'drizzle-orm'
import { affiliate, fieldProspect, organization, payout, scoutPayLine, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { usePayoutService } from '../../../payments/server/utils/payouts'
import { clawBackUntil, payLineWords, type ClawBackWhy, type ScoutPayKind } from '../../shared/utils/scoutPay'
import { SCOUT_PAY_RULES } from '../../shared/utils/scoutPayRules'
import { platformOrg } from './scoutAccess'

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
  const people = await db.select({ id: affiliate.id, name: affiliate.name, hasAccount: sql<boolean>`${affiliate.payoutRecipientRef} is not null`, email: user.email }).from(affiliate).leftJoin(user, eq(user.id, affiliate.scoutId))
    .where(sql`exists (select 1 from scout_pay_line l where l.affiliate_id = ${affiliate.id})`).orderBy(affiliate.name)
  const lines = await scoutPayLines(eq(scoutPayLine.organizationId, org.id))
  return {
    slug: org.slug!, on: rules.pay === 'on', transfersOn: usePayoutService().enabled,
    people: people.map((p) => {
      const theirs = lines.filter(l => l.affiliateId === p.id)
      const sum = (ls: typeof lines) => ls.reduce((n, l) => n + l.amountPesewas, 0)
      return {
        ...p, waitingPesewas: sum(theirs.filter(l => !l.payout)), onListPesewas: sum(theirs.filter(l => l.payout && l.payoutStatus !== 'paid')), paidPesewas: sum(theirs.filter(l => l.payoutStatus === 'paid')),
        /** Fees taken back, ever */
        takenBack: theirs.filter(l => l.kind === 'claw_back').length, more: theirs.length > LINES_SHOWN,
        lines: theirs.slice(0, LINES_SHOWN).map(l => ({ ...l, /** Until when this fee can be taken back; null when it can't be */ until: l.kind === 'partner' && !l.takenBack && clawBackUntil(l.onDate, rules.clawBackDays) >= today ? clawBackUntil(l.onDate, rules.clawBackDays) : null }))
      }
    })
  }
}
export type ScoutPayOffice = Awaited<ReturnType<typeof scoutPayOffice>>
