import { and, eq, isNull, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import { testCase, testPlan } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../utils/requireLabAdmin'
import { parsePlanCsv } from '../../../../../shared/utils/testPlanCsv'

/**
 * POST /api/admin/lab/plans — sys-admins only (#279, D64). Loads a plan's
 * tests from pasted CSV, creating the plan by name if new. Tests are matched
 * by number: new ones added, changed ones updated, ones no longer listed
 * retired (never deleted, so reports keep them), a retired one brought back
 * if listed again. Nothing is saved if any line is wrong.
 */
const body = z.object({
  name: z.string().trim().min(3).max(120),
  docUrl: z.url().startsWith('https://').max(500).nullable().optional(),
  csv: z.string().max(200_000)
}).strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Give the plan\'s name and its tests' })
  const { name, docUrl, csv } = parsed.data
  const { cases, errors } = parsePlanCsv(csv)
  if (errors.length) throw createError({ statusCode: 400, statusMessage: errors[0], data: { errors } })

  const result = await getAdminDB().transaction(async (tx) => {
    const [plan] = await tx.insert(testPlan).values({ name, docUrl: docUrl ?? null })
      .onConflictDoUpdate({ target: testPlan.name, set: docUrl === undefined ? { updatedAt: new Date() } : { docUrl, updatedAt: new Date() } })
      .returning({ id: testPlan.id })
    const planId = plan!.id
    const before = await tx.select().from(testCase).where(eq(testCase.planId, planId))
    const byNumber = new Map(before.map(c => [c.number, c]))
    let added = 0, updated = 0, unchanged = 0
    for (const c of cases) {
      const old = byNumber.get(c.number)
      if (!old) {
        await tx.insert(testCase).values({ planId, ...c })
        added++
      }
      else if (old.section !== c.section || old.title !== c.title || old.minutes !== c.minutes || old.access !== c.access || old.sortOrder !== c.sortOrder || old.retiredAt) {
        await tx.update(testCase).set({ ...c, retiredAt: null }).where(eq(testCase.id, old.id))
        updated++
      }
      else unchanged++
    }
    const retired = await tx.update(testCase).set({ retiredAt: new Date() })
      .where(and(eq(testCase.planId, planId), isNull(testCase.retiredAt), notInArray(testCase.number, cases.map(c => c.number))))
      .returning({ id: testCase.id })
    return { planId, added, updated, unchanged, retired: retired.length }
  })

  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.plan.load', targetType: 'test_plan', targetId: result.planId, status: 'success', details: JSON.stringify({ added: result.added, updated: result.updated, retired: result.retired }) })
  return result
})
