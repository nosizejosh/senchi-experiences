import { and, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { testAssignment, testCase, testRound, tester } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { requireLabAdmin } from '../../../../../utils/requireLabAdmin'
import { canCover, labCell } from '../../../../../../shared/utils/labMatrix'

/**
 * POST /api/admin/lab/rounds/:id/assignments — sys-admins only (#282): give
 * an active tester some sections of a plan on one cell. The tester must
 * have a phone and browser listed for the cell, and each section must have
 * tests for it (phones: guest tests; laptop: back-office tests). Sections
 * they already have on that cell are skipped.
 */
const body = z.object({
  testerId: z.uuid(),
  planId: z.uuid(),
  cell: z.string(),
  sections: z.array(z.string().regex(/^(0|[A-Z]{1,3})$/)).min(1).max(60)
}).strict()

export default defineEventHandler(async (event) => {
  const admin = await requireLabAdmin(event)
  const roundId = getRouterParam(event, 'id') ?? ''
  if (!z.uuid().safeParse(roundId).success) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the assignment' })
  const b = parsed.data
  const cell = labCell(b.cell)
  if (!cell) throw createError({ statusCode: 400, statusMessage: 'Unknown phone and network' })
  const db = getAdminDB()
  const [round] = await db.select({ status: testRound.status }).from(testRound).where(eq(testRound.id, roundId)).limit(1)
  if (!round) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (round.status !== 'open') throw createError({ statusCode: 409, statusMessage: 'This round is closed' })
  const [t] = await db.select().from(tester).where(eq(tester.id, b.testerId)).limit(1)
  if (!t || t.status !== 'active') throw createError({ statusCode: 400, statusMessage: 'That tester isn\'t active' })
  if (!canCover(cell, t.devices)) throw createError({ statusCode: 400, statusMessage: `That tester has no ${cell.label.split(' · ').slice(0, 2).join(' with ')} listed` })
  const sections = [...new Set(b.sections)]
  const have = await db.select({ section: testCase.section }).from(testCase)
    .where(and(eq(testCase.planId, b.planId), inArray(testCase.section, sections), eq(testCase.access, cell.access), isNull(testCase.retiredAt)))
  const empty = sections.filter(s => !have.some(h => h.section === s))
  if (empty.length) throw createError({ statusCode: 400, statusMessage: `No ${cell.access === 'guest' ? 'phone' : 'laptop'} tests in section ${empty.join(', ')}` })
  const made = await db.insert(testAssignment).values(sections.map(section => ({ roundId, testerId: t.id, planId: b.planId, section, cell: cell.key })))
    .onConflictDoNothing().returning({ id: testAssignment.id })
  await logAuditEvent({ userId: admin.id, category: 'platform', action: 'testlab.round.assign', targetType: 'test_round', targetId: roundId, status: 'success', details: JSON.stringify({ tester: t.id, cell: cell.key, sections, made: made.length }) })
  setResponseStatus(event, 201)
  return { made: made.length, skipped: sections.length - made.length }
})
