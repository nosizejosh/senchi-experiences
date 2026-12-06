import { and, desc, eq, gte, lt } from 'drizzle-orm'
import { testCase, testReport } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireTester } from '../../utils/tester'
import { labPaySettings, monthRange } from '../../utils/labData'
import { monthPay } from '../../../shared/utils/labPay'

/**
 * GET /api/lab/pay?month=YYYY-MM — the tester's own statement (#280, D64):
 * each report reviewed that month and the pay it earns. Paused testers can
 * still see what they're owed.
 */
export default defineEventHandler(async (event) => {
  const { tester: me } = await requireTester(event, { active: false })
  const { month, from, to } = monthRange(getQuery(event).month as string | undefined)
  const rows = await getAdminDB()
    .select({ id: testReport.id, number: testCase.number, title: testCase.title, result: testReport.result, status: testReport.reviewStatus, reason: testReport.reviewReason, minutes: testReport.minutes, verifiedMinutes: testReport.verifiedMinutes, newIssue: testReport.newIssue, issueNumber: testReport.issueNumber, reviewedAt: testReport.reviewedAt })
    .from(testReport).innerJoin(testCase, eq(testCase.id, testReport.caseId))
    .where(and(eq(testReport.testerId, me.id), gte(testReport.reviewedAt, from), lt(testReport.reviewedAt, to)))
    .orderBy(desc(testReport.reviewedAt))
  const settings = await labPaySettings()
  const pay = monthPay(rows.filter(r => r.status === 'accepted').map(r => ({ testerId: me.id, verifiedMinutes: r.verifiedMinutes, newIssue: r.newIssue })), settings)
  return { month, reports: rows, pay: pay.lines[0] ?? null, ratePesewas: settings.ratePesewas, bonusPesewas: settings.bonusPesewas }
})
