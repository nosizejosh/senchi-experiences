import { and, eq } from 'drizzle-orm'
import { invitation, member, user as userTable } from '~~/server/database/schema'
import { useServerAuth } from '~~/server/utils/auth'
import { getAdminDB } from '~~/server/utils/db-admin'
import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { roleMay } from '~~/server/utils/permissions'
import { memberRole } from '~~/server/utils/orgKinds'
import { platformOrg } from '../../../../utils/scoutAccess'

/**
 * POST /api/admin/scouts/people — a sys-admin invites a scout by email
 * (#1102, D441): the site's ordinary invitation, with the scout's role, so
 * the message goes through the outbox like any other (D88). It is good for a
 * week, as the ones Settings → Members sends are.
 */
const INVITE_FOR_MS = 604_800_000
const body = z.object({ email: z.email().max(254) }).strict()
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Type their email address.' })
  const org = await platformOrg()
  if (!roleMay(await memberRole(org.id, user.id), 'invitation', 'create')) throw createError({ statusCode: 403, statusMessage: `Only an owner or admin of ${org.name} can invite. Ask one of them.` })
  const email = input.data.email.toLowerCase()
  const [already] = await getAdminDB().select({ role: member.role }).from(member).innerJoin(userTable, eq(userTable.id, member.userId)).where(and(eq(member.organizationId, org.id), eq(userTable.email, email))).limit(1)
  if (already) throw createError({ statusCode: 409, statusMessage: already.role === 'scout' ? 'They are a scout already.' : 'They are on the team already, so they can\'t be a scout with that address.' })
  try {
    const made = await (useServerAuth().api as unknown as { createInvitation: (o: { headers: Headers, body: { email: string, role: string, organizationId: string } }) => Promise<{ id: string }> }).createInvitation({ headers: event.headers, body: { email, role: 'scout', organizationId: org.id } })
    await getAdminDB().update(invitation).set({ expiresAt: new Date(Date.now() + INVITE_FOR_MS) }).where(eq(invitation.id, made.id))
  }
  catch (err) {
    const e = err as { statusCode?: number, body?: { message?: string } }
    throw createError({ statusCode: e.statusCode && e.statusCode < 500 ? 409 : 502, statusMessage: e.body?.message ?? 'The invitation didn\'t go. Try again.' })
  }
  return { ok: true }
})
