import { and, asc, desc, eq, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { testAssignment, testCase, testPlan, testReport, testRound, tester, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'
import { labPaySettings } from '../../../../utils/labData'
import { labCell } from '../../../../../shared/utils/labMatrix'
import { maxVerifiedMinutes } from '../../../../../shared/utils/labPay'

/**
 * GET /api/admin/lab/reports?status=pending|accepted|rejected&round=&report=
 * — sys-admins only (#281): the review queue, oldest first while pending,
 * newest first otherwise; or one report by id. Each with what's needed to
 * judge it, the most verified minutes it can earn, and screenshot ids.
 */
const q = z.object({ status: z.enum(['pending', 'accepted', 'rejected']).default('pending'), round: z.uuid().optional(), report: z.uuid().optional() })

export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  const parsed = q.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Check the filter' })
  const { status, round, report } = parsed.data
  const where: SQL[] = report ? [eq(testReport.id, report)] : [eq(testReport.reviewStatus, status)]
  if (round && !report) where.push(eq(testAssignment.roundId, round))
  const rows = await getAdminDB()
    .select({ r: testReport, number: testCase.number, title: testCase.title, standard: testCase.minutes, section: testAssignment.section, cell: testAssignment.cell, planName: testPlan.name, planUrl: testPlan.docUrl, roundName: testRound.name, roundId: testRound.id, testerName: userTable.name })
    .from(testReport)
    .innerJoin(testCase, eq(testCase.id, testReport.caseId))
    .innerJoin(testAssignment, eq(testAssignment.id, testReport.assignmentId))
    .innerJoin(testPlan, eq(testPlan.id, testAssignment.planId))
    .innerJoin(testRound, eq(testRound.id, testAssignment.roundId))
    .innerJoin(tester, eq(tester.id, testReport.testerId))
    .innerJoin(userTable, eq(userTable.id, tester.userId))
    .where(and(...where))
    .orderBy(status === 'pending' && !report ? asc(testReport.submittedAt) : desc(testReport.reviewedAt))
    .limit(200)
  const { verifiedFactor } = await labPaySettings()
  return rows.map(({ r, ...x }) => ({
    ...x, ...r, cellLabel: labCell(x.cell)?.label ?? x.cell,
    maxVerified: maxVerifiedMinutes(r.minutes, x.standard, verifiedFactor)
  }))
})
