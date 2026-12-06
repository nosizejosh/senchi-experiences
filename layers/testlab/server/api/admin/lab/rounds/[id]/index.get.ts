import { and, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { testAssignment, testCase, testPlan, testReport, testRound, tester, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireLabAdmin } from '../../../../../utils/requireLabAdmin'
import { labPaySettings } from '../../../../../utils/labData'
import { LAB_CELLS, cellsForAccess, labCell } from '../../../../../../shared/utils/labMatrix'

/**
 * GET /api/admin/lab/rounds/:id — sys-admins only (#282): the round, its
 * assignments with progress, each tester's load against their monthly hours,
 * and the coverage grid: for every section of the round's plans, each cell's
 * tests with an accepted report on that cell out of the tests it needs.
 */
export default defineEventHandler(async (event) => {
  await requireLabAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const db = getAdminDB()
  const [round] = await db.select().from(testRound).where(eq(testRound.id, id)).limit(1)
  if (!round) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const as = await db.select({ a: testAssignment, testerName: userTable.name, planName: testPlan.name })
    .from(testAssignment).innerJoin(tester, eq(tester.id, testAssignment.testerId)).innerJoin(userTable, eq(userTable.id, tester.userId))
    .innerJoin(testPlan, eq(testPlan.id, testAssignment.planId))
    .where(eq(testAssignment.roundId, id))
  const planIds = [...new Set(as.map(x => x.a.planId))]
  const cases = planIds.length ? await db.select().from(testCase).where(and(inArray(testCase.planId, planIds), isNull(testCase.retiredAt))) : []
  const reports = as.length ? await db.select({ assignmentId: testReport.assignmentId, caseId: testReport.caseId, status: testReport.reviewStatus }).from(testReport).where(inArray(testReport.assignmentId, as.map(x => x.a.id))) : []
  const { hoursPerTester } = await labPaySettings()

  const assignments = as.map(({ a, testerName, planName }) => {
    const own = cases.filter(c => c.planId === a.planId && c.section === a.section && c.access === labCell(a.cell)?.access)
    const rs = reports.filter(r => r.assignmentId === a.id)
    return {
      id: a.id, testerId: a.testerId, testerName, planId: a.planId, planName, section: a.section, cell: a.cell, cellLabel: labCell(a.cell)?.label ?? a.cell,
      tests: own.length, minutes: own.reduce((n, c) => n + c.minutes, 0),
      sent: rs.length, accepted: rs.filter(r => r.status === 'accepted').length, pending: rs.filter(r => r.status === 'pending').length
    }
  })
  const load = new Map<string, { testerId: string, testerName: string, minutes: number }>()
  for (const x of assignments) {
    const l = load.get(x.testerId) ?? { testerId: x.testerId, testerName: x.testerName, minutes: 0 }
    l.minutes += x.minutes
    load.set(x.testerId, l)
  }

  const coverage = planIds.map((planId) => {
    const pcs = cases.filter(c => c.planId === planId && c.access !== 'sysadmin')
    const sections = [...new Set(pcs.map(c => c.section))].sort((x, y) => x.length - y.length || x.localeCompare(y))
    return {
      planId, planName: as.find(x => x.a.planId === planId)!.planName,
      sections: sections.map(section => ({
        section,
        cells: Object.fromEntries(LAB_CELLS.map((cell) => {
          const need = pcs.filter(c => c.section === section && cellsForAccess(c.access).some(x => x.key === cell.key))
          if (!need.length) return [cell.key, null]
          const here = as.filter(x => x.a.planId === planId && x.a.section === section && x.a.cell === cell.key).map(x => x.a.id)
          const done = new Set(reports.filter(r => here.includes(r.assignmentId) && r.status === 'accepted').map(r => r.caseId))
          return [cell.key, { needed: need.length, accepted: need.filter(c => done.has(c.id)).length, assigned: here.length > 0 }]
        }))
      }))
    }
  })
  return { round, assignments, load: [...load.values()].map(l => ({ ...l, limitMinutes: hoursPerTester * 60 })), coverage, cells: LAB_CELLS.map(c => ({ key: c.key, label: c.label })) }
})
