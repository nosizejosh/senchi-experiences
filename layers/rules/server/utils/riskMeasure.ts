import { and, eq, isNull } from 'drizzle-orm'
import { organization, risk, riskObligation } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { is, no, type Worked } from '../../shared/measures/sums'
import { daysApart } from '../../shared/utils/controlRoom'

/**
 * R38's measure (#1125, D448), read each hour and at once after a change: for
 * each open risk the days since it was last reviewed, and for each open paper
 * the days until it lapses (below 0: it has). `review` and `lapse` are the
 * worst of each. A paper nobody has given a date has no number and says so:
 * it may have lapsed already. A paper's `bottom` is
 * the months until it comes round again, which its notice depends on. Kept apart from the register so the measures
 * don't lean on it.
 */
export async function riskReviewParts(day: string): Promise<Worked[]> {
  const db = getAdminDB()
  const mine = eq(organization.isPlatform, true)
  const [risks, papers] = await Promise.all([
    db.select({ id: risk.id, on: risk.reviewedOn }).from(risk).innerJoin(organization, eq(organization.id, risk.organizationId)).where(and(mine, isNull(risk.closedAt))),
    db.select({ id: riskObligation.id, on: riskObligation.lapsesOn, every: riskObligation.everyMonths }).from(riskObligation).innerJoin(organization, eq(organization.id, riskObligation.organizationId)).where(and(mine, isNull(riskObligation.closedAt)))
  ])
  const since = risks.map(r => ({ id: r.id, days: Math.max(0, daysApart(r.on, day)) }))
  const left = papers.map(p => ({ id: p.id, days: p.on ? daysApart(day, p.on) : null, every: p.every }))
  const dated = left.flatMap(p => p.days == null ? [] : [p.days])
  return [
    since.length ? is('review', 'days', Math.max(...since.map(r => r.days))) : no('review', 'days', 'no_risks'),
    dated.length ? is('lapse', 'days', Math.min(...dated)) : no('lapse', 'days', papers.length ? 'no_date' : 'no_papers'),
    ...since.map(r => is(`risk:${r.id}`, 'days', r.days)),
    ...left.map(p => p.days == null ? no(`paper:${p.id}`, 'days', 'no_date') : { ...is(`paper:${p.id}`, 'days', p.days), ...(p.every ? { bottom: p.every } : {}) })
  ]
}
