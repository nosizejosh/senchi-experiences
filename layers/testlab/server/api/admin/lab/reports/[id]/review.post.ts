import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { organization, testAssignment, testCase, testPlan, testReport } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../../utils/requireLabAdmin'
import { labPaySettings } from '../../../../../utils/labData'
import { commentOnIssue, createIssue, githubReady } from '../../../../../utils/github'
import { issueBody, issueTitle } from '../../../../../../shared/utils/labIssue'
import { maxVerifiedMinutes } from '../../../../../../shared/utils/labPay'

/**
 * POST /api/admin/lab/reports/:id/review — sys-admins only (#281, D64).
 * Accept (verified minutes, at most the cap) or reject (a reason the tester
 * sees) a pending report. An accepted fail or block can open a GitHub issue
 * (`bug`, `tester-report`; earns the bonus) or be linked to an open one as a
 * repeat (a comment is added there when GitHub is connected). If GitHub
 * refuses, nothing is saved.
 */
const body = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('reject'), reason: z.string().trim().min(5).max(500) }).strict(),
  z.object({
    decision: z.literal('accept'),
    reason: z.string().trim().max(500).optional(),
    verifiedMinutes: z.number().int().min(0).max(720).optional(),
    issue: z.enum(['none', 'new', 'duplicate']).default('none'),
    duplicateOf: z.number().int().min(1).max(1_000_000).optional()
  }).strict().refine(b => b.issue !== 'duplicate' || !!b.duplicateOf, { message: 'Give the open issue\'s number', path: ['duplicateOf'] })
])

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(id).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the review' })
  const b = parsed.data
  const db = getAdminDB()
  const [row] = await db.select({ r: testReport, c: testCase, planName: testPlan.name })
    .from(testReport).innerJoin(testCase, eq(testCase.id, testReport.caseId))
    .innerJoin(testAssignment, eq(testAssignment.id, testReport.assignmentId))
    .innerJoin(testPlan, eq(testPlan.id, testAssignment.planId))
    .where(eq(testReport.id, id)).limit(1)
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (row.r.reviewStatus !== 'pending') throw createError({ statusCode: 409, statusMessage: 'Already reviewed; the tester must send it again first' })

  const now = new Date()
  if (b.decision === 'reject') {
    await db.update(testReport).set({ reviewStatus: 'rejected', reviewReason: b.reason, verifiedMinutes: 0, reviewedBy: admin.id, reviewedAt: now })
      .where(and(eq(testReport.id, id), eq(testReport.reviewStatus, 'pending')))
    await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.report.reject', targetType: 'test_report', targetId: id, status: 'success' })
    return { ok: true, status: 'rejected' }
  }

  if (b.issue !== 'none' && row.r.result === 'pass') throw createError({ statusCode: 400, statusMessage: 'A passed test doesn\'t open an issue' })
  const { verifiedFactor } = await labPaySettings()
  const cap = maxVerifiedMinutes(row.r.minutes, row.c.minutes, verifiedFactor)
  const verified = Math.min(b.verifiedMinutes ?? cap, cap)

  let issueNumber: number | null = null
  if (b.issue !== 'none') {
    const [platform] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
    const base = (process.env.NUXT_APP_URL || getRequestURL(event).origin).replace(/\/$/, '')
    const src = {
      planName: row.planName, number: row.c.number, title: row.c.title, result: row.r.result, build: row.r.build,
      deviceModel: row.r.deviceModel, os: row.r.os, browser: row.r.browser, network: row.r.network, downMbps: row.r.downMbps, town: row.r.town,
      steps: row.r.steps, notes: row.r.notes, reviewNote: b.reason || null, screenshots: row.r.evidence.length, recordingUrl: row.r.recordingUrl,
      reportUrl: `${base}/admin/${platform?.slug ?? '82brands'}/system/test-lab?tab=review&report=${id}`
    }
    if (b.issue === 'new') issueNumber = (await createIssue(issueTitle(src), issueBody(src), ['bug', 'tester-report'])).number
    else {
      issueNumber = b.duplicateOf!
      if (githubReady()) await commentOnIssue(issueNumber, `Seen again in the Test Lab:\n\n${issueBody(src)}`)
    }
  }

  await db.update(testReport).set({ reviewStatus: 'accepted', reviewReason: b.reason || null, verifiedMinutes: verified, reviewedBy: admin.id, reviewedAt: now, issueNumber, newIssue: b.issue === 'new' })
    .where(and(eq(testReport.id, id), eq(testReport.reviewStatus, 'pending')))
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.report.accept', targetType: 'test_report', targetId: id, status: 'success', details: JSON.stringify({ verifiedMinutes: verified, issue: b.issue, issueNumber }) })
  return { ok: true, status: 'accepted', verifiedMinutes: verified, issueNumber }
})
