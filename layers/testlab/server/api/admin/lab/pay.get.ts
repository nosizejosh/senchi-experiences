import { and, eq, gte, inArray, lt } from 'drizzle-orm'
import { testReport, tester, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../utils/requireLabAdmin'
import { labPaySettings, monthRange } from '../../../utils/labData'
import { monthPay } from '../../../../shared/utils/labPay'

/**
 * GET /api/admin/lab/pay?month=YYYY-MM[&format=csv] — sys-admins only (#282,
 * D64): the payout list for a month, from accepted reports reviewed in it.
 * Each tester's verified time, base, bonus, total and MoMo details; a flag
 * when a tester went over their hours or all together over the monthly cap.
 * The CSV is for paying by mobile money; its download is audited.
 */
const csvCell = (v: string | number | null) => {
  const s = v === null ? '' : String(v)
  return /^[=+\-@]/.test(s) ? `'${s}` : /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const query = getQuery(event)
  const { month, from, to } = monthRange(query.month as string | undefined)
  const db = getAdminDB()
  const reports = await db.select({ testerId: testReport.testerId, verifiedMinutes: testReport.verifiedMinutes, newIssue: testReport.newIssue })
    .from(testReport).where(and(eq(testReport.reviewStatus, 'accepted'), gte(testReport.reviewedAt, from), lt(testReport.reviewedAt, to)))
  const settings = await labPaySettings()
  const pay = monthPay(reports, settings)
  const people = pay.lines.length
    ? await db.select({ id: tester.id, name: userTable.name, momoName: tester.momoName, momoNumber: tester.momoNumber, momoNetwork: tester.momoNetwork })
      .from(tester).innerJoin(userTable, eq(userTable.id, tester.userId)).where(inArray(tester.id, pay.lines.map(l => l.testerId)))
    : []
  const lines = pay.lines.map(l => ({ ...l, ...people.find(p => p.id === l.testerId) })).sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))

  if (query.format === 'csv') {
    await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.pay.export', targetType: 'test_report', targetId: month, status: 'success', details: JSON.stringify({ testers: lines.length, totalPesewas: pay.totalPesewas }) })
    const rows = [
      ['Month', 'Tester', 'MoMo name', 'MoMo number', 'Network', 'Verified minutes', 'New issues', 'Base GHS', 'Bonus GHS', 'Total GHS'],
      ...lines.map(l => [month, l.name ?? '', l.momoName, l.momoNumber, l.momoNetwork, l.verifiedMinutes, l.newIssues, (l.basePesewas / 100).toFixed(2), (l.bonusPesewas / 100).toFixed(2), (l.totalPesewas / 100).toFixed(2)])
    ]
    setResponseHeaders(event, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="test-lab-pay-${month}.csv"`, 'cache-control': 'no-store' })
    return rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
  }
  return { month, lines, totalPesewas: pay.totalPesewas, overCap: pay.overCap, settings }
})
