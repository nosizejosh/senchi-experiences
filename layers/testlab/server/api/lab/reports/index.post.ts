import { and, eq, inArray, isNull, notInArray, or } from 'drizzle-orm'
import { z } from 'zod'
import { testAssignment, testCase, testEvidence, testReport, testRound } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireTester } from '../../../utils/tester'
import { BROWSERS, DEVICE_KINDS } from '../../../utils/testerFields'
import { fitsCell, labCell } from '../../../../shared/utils/labMatrix'

/**
 * POST /api/lab/reports — an active tester reports one test (#280, D64), or
 * changes a report that is pending or was rejected (it goes back to the
 * review queue). The phone, browser and network must fit the assignment's
 * cell, so coverage means what it says. Accepted reports are locked.
 */
const body = z.object({
  assignmentId: z.uuid(),
  caseId: z.uuid(),
  result: z.enum(['pass', 'fail', 'blocked']),
  deviceKind: z.enum(DEVICE_KINDS),
  deviceModel: z.string().trim().min(2).max(60),
  os: z.string().trim().max(40).nullable().optional(),
  browser: z.enum(BROWSERS),
  network: z.enum(['wifi', '4g', '3g', 'patchy']),
  downMbps: z.number().min(0).max(1000),
  upMbps: z.number().min(0).max(1000).nullable().optional(),
  latencyMs: z.number().int().min(0).max(10000).nullable().optional(),
  town: z.string().trim().min(2).max(60),
  build: z.string().trim().min(1).max(40),
  notes: z.string().trim().max(2000).nullable().optional(),
  steps: z.string().trim().max(2000).nullable().optional(),
  minutes: z.number().int().min(1).max(480),
  evidence: z.array(z.uuid()).max(5).default([]),
  recordingUrl: z.url().startsWith('https://').max(500).nullable().optional()
}).strict().refine(b => b.result === 'pass' || (b.steps ?? '').length >= 10, { message: 'Say what you did and what went wrong (steps), at least a line', path: ['steps'] })

export default defineEventHandler(async (event) => {
  const { tester: me } = await requireTester(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the report' })
  const b = parsed.data
  const db = getAdminDB()

  const [a] = await db.select({ a: testAssignment, status: testRound.status }).from(testAssignment)
    .innerJoin(testRound, eq(testRound.id, testAssignment.roundId))
    .where(and(eq(testAssignment.id, b.assignmentId), eq(testAssignment.testerId, me.id))).limit(1)
  if (!a) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (a.status !== 'open') throw createError({ statusCode: 409, statusMessage: 'This round is closed' })
  const cell = labCell(a.a.cell)
  const [c] = await db.select().from(testCase).where(and(eq(testCase.id, b.caseId), eq(testCase.planId, a.a.planId), eq(testCase.section, a.a.section), isNull(testCase.retiredAt))).limit(1)
  if (!c || !cell || c.access !== cell.access) throw createError({ statusCode: 404, statusMessage: 'That test isn\'t in your assignment' })
  if (!fitsCell(cell, b)) throw createError({ statusCode: 400, statusMessage: `This assignment is for ${cell.label}` })

  const [existing] = await db.select({ id: testReport.id, status: testReport.reviewStatus }).from(testReport)
    .where(and(eq(testReport.assignmentId, a.a.id), eq(testReport.caseId, c.id))).limit(1)
  if (existing?.status === 'accepted') throw createError({ statusCode: 409, statusMessage: 'This report was accepted, so it can\'t change' })
  if (b.evidence.length) {
    const mine = await db.select({ id: testEvidence.id }).from(testEvidence)
      .where(and(inArray(testEvidence.id, b.evidence), eq(testEvidence.testerId, me.id), existing ? or(isNull(testEvidence.reportId), eq(testEvidence.reportId, existing.id)) : isNull(testEvidence.reportId)))
    if (mine.length !== new Set(b.evidence).size) throw createError({ statusCode: 400, statusMessage: 'A screenshot is missing; add it again' })
  }

  const values = {
    result: b.result, deviceKind: b.deviceKind, deviceModel: b.deviceModel, os: b.os ?? null, browser: b.browser, network: b.network,
    downMbps: b.downMbps, upMbps: b.upMbps ?? null, latencyMs: b.latencyMs ?? null, town: b.town, build: b.build,
    notes: b.notes || null, steps: b.steps || null, minutes: b.minutes, evidence: [...new Set(b.evidence)], recordingUrl: b.recordingUrl ?? null,
    submittedAt: new Date(), reviewStatus: 'pending', reviewReason: null, verifiedMinutes: null, reviewedBy: null, reviewedAt: null, issueNumber: null, newIssue: false
  }
  const id = await db.transaction(async (tx) => {
    let reportId = existing?.id
    if (reportId) await tx.update(testReport).set(values).where(eq(testReport.id, reportId))
    else reportId = (await tx.insert(testReport).values({ assignmentId: a.a.id, caseId: c.id, testerId: me.id, ...values }).returning({ id: testReport.id }))[0]!.id
    // Screenshots dropped from the report are deleted; the rest are attached to it
    await tx.delete(testEvidence).where(and(eq(testEvidence.reportId, reportId), values.evidence.length ? notInArray(testEvidence.id, values.evidence) : undefined))
    if (values.evidence.length) await tx.update(testEvidence).set({ reportId }).where(inArray(testEvidence.id, values.evidence))
    return reportId
  })
  setResponseStatus(event, existing ? 200 : 201)
  return { id, status: 'pending' }
})
