import { asc, sql } from 'drizzle-orm'
import { testCase, testPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'

/** GET /api/admin/lab/plans — sys-admins only (#279): each plan with its live tests per section */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  const db = getAdminDB()
  const plans = await db.select().from(testPlan).orderBy(asc(testPlan.name))
  const counts = await db
    .select({ planId: testCase.planId, section: testCase.section, tests: sql<number>`count(*)::int`, minutes: sql<number>`sum(${testCase.minutes})::int` })
    .from(testCase)
    .where(sql`${testCase.retiredAt} is null`)
    .groupBy(testCase.planId, testCase.section)
  return plans.map(p => {
    const sections = counts.filter(c => c.planId === p.id).sort((a, b) => a.section.length - b.section.length || a.section.localeCompare(b.section))
    return { ...p, sections: sections.map(({ section, tests, minutes }) => ({ section, tests, minutes })), tests: sections.reduce((n, s) => n + s.tests, 0) }
  })
})
