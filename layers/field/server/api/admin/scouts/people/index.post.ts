import { and, eq } from 'drizzle-orm'
import { member, user as userTable } from '~~/server/database/schema'
import { useServerAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { platformOrg } from '../../../../utils/scoutAccess'

/**
 * POST /api/admin/scouts/people — a sys-admin invites a scout by email
 * (#1102, D441): the site's ordinary invitation, with the scout's role, so
 * the message goes through the outbox like any other (D88).
 */
const body = z.object({ email: z.email().max(254) }).strict()
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Type their email address.' })
  const org = await platformOrg()
  const email = input.data.email.toLowerCase()
  const [already] = await getAdminDB().select({ role: member.role }).from(member).innerJoin(userTable, eq(userTable.id, member.userId)).where(and(eq(member.organizationId, org.id), eq(userTable.email, email))).limit(1)
  if (already) throw createError({ statusCode: 409, statusMessage: already.role === 'scout' ? 'They are a scout already.' : 'They are on the team already, so they can\'t be a scout with that address.' })
  try {
    await useServerAuth().api.createInvitation({ headers: event.headers, body: { email, role: 'scout', organizationId: org.id } })
  }
  catch (err) {
    const e = err as { statusCode?: number, body?: { message?: string } }
    throw createError({ statusCode: e.statusCode && e.statusCode < 500 ? 409 : 502, statusMessage: e.body?.message ?? 'The invitation didn\'t go. Try again.' })
  }
  return { ok: true }
})
