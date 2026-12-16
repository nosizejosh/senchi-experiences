import { and, eq, inArray } from 'drizzle-orm'
import { testAssignment, testPlan, testReport, testRound } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireTester } from '../../utils/tester'
import { casesForAssignments } from '../../utils/labData'
import { labCell } from '../../../shared/utils/labMatrix'
import { ensureTestPlansLoaded, loadPlanFiles } from '../../utils/testPlanFiles'
import { renderPlanMd } from '../../utils/planMarkdown'

/**
 * GET /api/lab/rounds — an active tester's open rounds (#280, D64): each
 * assignment with its tests and the tester's own report on each. Each test
 * carries its steps and expected result, and each assignment its section's
 * notes and the plan's test data (section 0), from the master test plan in
 * the deployed files (#484, D156). Only the tests assigned to them; section
 * 0's sysadmin set-up stays with Josh.
 */
export default defineEventHandler(async (event) => {
  const { tester: me } = await requireTester(event)
  const db = getAdminDB()
  const rows = await db.select({ a: testAssignment, round: testRound, plan: { name: testPlan.name, docUrl: testPlan.docUrl } })
    .from(testAssignment)
    .innerJoin(testRound, eq(testRound.id, testAssignment.roundId))
    .innerJoin(testPlan, eq(testPlan.id, testAssignment.planId))
    .where(and(eq(testAssignment.testerId, me.id), eq(testRound.status, 'open')))
  await ensureTestPlansLoaded()
  const { files } = await loadPlanFiles()
  const cases = await casesForAssignments(rows.map(r => r.a))
  const reports = rows.length
    ? await db.select({ id: testReport.id, assignmentId: testReport.assignmentId, caseId: testReport.caseId, result: testReport.result, status: testReport.reviewStatus, reason: testReport.reviewReason, issueNumber: testReport.issueNumber })
      .from(testReport).where(and(eq(testReport.testerId, me.id), inArray(testReport.assignmentId, rows.map(r => r.a.id))))
    : []
  const rounds = new Map<string, { id: string, name: string, kind: string, source: string | null, dueOn: string, assignments: unknown[] }>()
  rows.forEach((r, i) => {
    const file = files.find(f => f.plan.name === r.plan.name)
    const section = file?.plan.sections.find(s => s.letter === r.a.section)
    const zero = file?.plan.sections.find(s => s.letter === '0')
    const setup = zero && r.a.section !== '0' ? [zero.intro, ...zero.tests.filter(t => !t.retired && t.access !== 'sysadmin').map(t => t.steps)].filter(Boolean).join('\n\n') : ''
    const round = rounds.get(r.round.id) ?? { id: r.round.id, name: r.round.name, kind: r.round.kind, source: r.round.source, dueOn: r.round.dueOn, assignments: [] }
    round.assignments.push({
      id: r.a.id, plan: r.plan, section: r.a.section, cell: r.a.cell, cellLabel: labCell(r.a.cell)?.label ?? r.a.cell,
      // A plan pasted before D156 has no file yet: its Claude Doc link stays until it moves
      inFiles: !!file,
      sectionName: section?.name ?? null,
      sectionHtml: renderPlanMd(section?.intro ?? ''),
      setupHtml: renderPlanMd(setup),
      cases: cases[i]!.map((c) => {
        const t = file?.plan.tests.find(x => x.number === c.number && !x.retired)
        return { id: c.id, number: c.number, title: c.title, minutes: c.minutes, stepsHtml: renderPlanMd(t?.steps ?? ''), expectedHtml: renderPlanMd(t?.expected ?? ''), report: reports.find(x => x.assignmentId === r.a.id && x.caseId === c.id) ?? null }
      })
    })
    rounds.set(r.round.id, round)
  })
  return [...rounds.values()].sort((a, b) => a.dueOn.localeCompare(b.dueOn))
})
