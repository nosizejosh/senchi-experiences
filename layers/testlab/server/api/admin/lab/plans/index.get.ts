import { asc, sql } from 'drizzle-orm'
import { testCase, testPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'
import { ensureTestPlansLoaded, loadPlanFiles } from '../../../../utils/testPlanFiles'

/**
 * GET /api/admin/lab/plans — sys-admins only (#279, #484): each plan with its
 * live tests per section, and the file it comes from (docs/test-plans, D156).
 * A plan with no file was loaded by CSV before D156 and stays for its reports.
 */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  await ensureTestPlansLoaded()
  const { files } = await loadPlanFiles()
  const db = getAdminDB()
  const plans = await db.select().from(testPlan).orderBy(asc(testPlan.name))
  const counts = await db
    .select({ planId: testCase.planId, section: testCase.section, tests: sql<number>`count(*)::int`, minutes: sql<number>`sum(${testCase.minutes})::int` })
    .from(testCase)
    .where(sql`${testCase.retiredAt} is null`)
    .groupBy(testCase.planId, testCase.section)
  return plans.map((p) => {
    const sections = counts.filter(c => c.planId === p.id).sort((a, b) => (a.section === '0' ? -1 : b.section === '0' ? 1 : a.section.length - b.section.length || a.section.localeCompare(b.section)))
    return {
      ...p,
      area: files.find(f => f.plan.name === p.name)?.area ?? null,
      sections: sections.map(({ section, tests, minutes }) => ({ section, tests, minutes })),
      tests: sections.reduce((n, s) => n + s.tests, 0)
    }
  })
})
