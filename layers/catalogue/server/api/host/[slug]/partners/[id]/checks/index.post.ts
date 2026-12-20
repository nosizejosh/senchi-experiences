import { and, eq } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { file, partnerCheck, partnership } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { REMINDER_RULES } from '~~/layers/booking/shared/utils/reminderRules'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { z } from 'zod'
import { noteProblem } from '~~/layers/booking/shared/utils/notes'

/**
 * POST /api/host/:slug/partners/:id/checks — record a licence, certificate or
 * safety check for a partner (#136, D166). Owners and admins. A kind that
 * needs a document takes a file from this host's own Files (#267); the
 * database refuses another organisation's file. A renewal is a new record:
 * the latest expiry of a kind is the one that counts. The note is staff-only
 * and refuses ID and card numbers. Guests see only the kind's own sentence.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date')
const body = z.object({
  kind: z.enum(CHECK_KIND_KEYS),
  checkedOn: day,
  expiresOn: day,
  fileId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(300).nullable().optional()
})

export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'Check the form' })
  const input = parsed.data
  const db = getAdminDB()

  const [deal] = await db.select().from(partnership)
    .where(and(eq(partnership.id, id), eq(partnership.hostOrganizationId, org.id))).limit(1)
  if (!deal) throw createError({ statusCode: 404, statusMessage: 'Partner not found' })

  const today = ghanaToday()
  if (input.checkedOn > today) throw createError({ statusCode: 400, statusMessage: 'The day it was checked can\'t be in the future' })
  if (input.expiresOn < input.checkedOn) throw createError({ statusCode: 400, statusMessage: 'It can\'t run out before the day it was checked' })
  if (input.expiresOn > `${Number(today.slice(0, 4)) + 6}${today.slice(4)}`) throw createError({ statusCode: 400, statusMessage: 'That expiry is more than 6 years away: check the date' })
  const info = CHECK_KINDS[input.kind]
  if (info.needsFile && !input.fileId) throw createError({ statusCode: 400, statusMessage: `Attach the document for "${info.label}" from Files` })
  if (input.fileId) {
    const [doc] = await db.select({ id: file.id }).from(file)
      .where(and(eq(file.id, input.fileId), eq(file.organizationId, org.id), eq(file.isActive, true))).limit(1)
    if (!doc) throw createError({ statusCode: 400, statusMessage: 'That document isn\'t in your Files' })
  }
  const note = input.note ? input.note : null
  if (note) {
    const problem = noteProblem(note)
    if (problem) throw createError({ statusCode: 400, statusMessage: problem })
  }

  const checkId = uuidv7()
  await db.insert(partnerCheck).values({
    id: checkId, organizationId: org.id, partnershipId: deal.id, partnerOrganizationId: deal.partnerOrganizationId,
    kind: input.kind, checkedOn: input.checkedOn, expiresOn: input.expiresOn, fileId: input.fileId ?? null, note, checkedBy: user.id
  })
  await logAuditEvent({
    userId: user.id, category: 'catalogue', action: 'partner_check.add', targetType: 'partnership', targetId: deal.id, status: 'success',
    details: JSON.stringify({ host: org.slug, check: checkId, kind: input.kind, expiresOn: input.expiresOn, document: !!input.fileId })
  })
  // Guests see the new line on their next page load (#177)
  await clearPublicCaches()
  return { ok: true, id: checkId, status: checkStatus(input.expiresOn, today, (await rulesNow(REMINDER_RULES)).checkWarnDays) }
})
