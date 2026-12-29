import { and, eq } from 'drizzle-orm'
import { affiliate, groupPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { ORGANISER_RULES } from '../../shared/utils/organiserRules'
import { isLive, organiserById, organisersOn } from './organiserData'

/**
 * A tour organiser's share (#992, D429): each has a row among the affiliates
 * (D171), tied to them by `organiser_id`, so what they earn is worked out,
 * lowered by a refund, paid on the Monday list and taxed by the code that does
 * it for affiliates. A booking carries that row when it is made: from a plan
 * they opened, or by the link their page leaves on a phone.
 */
type Db = ReturnType<typeof getAdminDB>

/** What their page's link says; an ordinary affiliate's can't start this way for them, since a slug is given once */
export const organiserRef = (slug: string) => `o-${slug}`.slice(0, 41).replace(/-+$/, '')

/** Their row, made the first time it's asked for: at approval, or when a booking or their page first asks, for one approved before this existed */
export async function ensureShareRow(db: Pick<Db, 'select' | 'insert'>, org: { id: string, name: string, slug: string | null }): Promise<string> {
  const had = async () => (await db.select({ id: affiliate.id }).from(affiliate).where(eq(affiliate.organiserId, org.id)).limit(1))[0]?.id
  const id = await had()
  if (id) return id
  // Someone else's link may have the name already: then their own id makes it theirs
  for (const slug of [organiserRef(org.slug ?? org.id), `o-${org.id}`]) {
    const [row] = await db.insert(affiliate).values({ slug, name: org.name, organiserId: org.id }).onConflictDoNothing().returning({ id: affiliate.id })
    if (row) return row.id
  }
  const again = await had()
  if (!again) throw new Error('Could not make an organiser\'s share row')
  return again
}

/** Their row, when a booking made now earns for them: page open (approved, not paused, organisers on), the row active and a share above nothing */
export async function earningRowOf(organiserId: string): Promise<string | null> {
  const db = getAdminDB()
  const [o, on, rules] = await Promise.all([organiserById(organiserId), organisersOn(), rulesNow(ORGANISER_RULES)])
  if (!o || !isLive(o, on)) return null
  // One approved before this existed gets their row here
  const id = await ensureShareRow(db, o)
  const [row] = await db.select({ id: affiliate.id, shareValue: affiliate.shareValue }).from(affiliate).where(and(eq(affiliate.id, id), eq(affiliate.active, true))).limit(1)
  return row && (row.shareValue ?? rules.shareBp) > 0 ? row.id : null
}

/** The row a booking of this shared plan carries: its organiser's, while they earn */
export async function planEarnsFor(groupPlanId: string | null | undefined): Promise<string | null> {
  if (!groupPlanId) return null
  const [g] = await getAdminDB().select({ organiserId: groupPlan.organiserId }).from(groupPlan).where(eq(groupPlan.id, groupPlanId)).limit(1)
  return g?.organiserId ? await earningRowOf(g.organiserId) : null
}

/** What their public page leaves on a phone, while a booking by it would earn for them */
export async function pageRef(organiserId: string): Promise<string | null> {
  const id = await earningRowOf(organiserId)
  return id ? (await getAdminDB().select({ slug: affiliate.slug }).from(affiliate).where(eq(affiliate.id, id)).limit(1))[0]?.slug ?? null : null
}
