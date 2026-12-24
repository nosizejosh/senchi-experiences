import { eq } from 'drizzle-orm'
import { z } from '../../../../../../../../shared/app/utils/zod'
import { user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { cantDo } from '../../../../../../utils/inStayHost'
import { said } from '../../../../../../utils/inStayRoute'

const body = z.object({ reason: z.enum(['cook', 'time', 'stock', 'other']), confirm: z.literal(true) }).strict()

/**
 * POST /api/host/:slug/in-stay/items/:id/cant — any member of the host, or a
 * sys-admin (#66, D312): the host can't do this. The item comes off the
 * booking and its money is owed back. It is sent at once only when the one
 * saying so is an owner or admin with two-step sign-in on (D104); otherwise
 * it waits for one. Another host's item is 404; a done one is 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const id = routeId(event)
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say why, and confirm.' })
  const [me] = await getAdminDB().select({ twoStep: userTable.twoFactorEnabled }).from(userTable).where(eq(userTable.id, access.user.id)).limit(1)
  return await said(() => cantDo(access.org.id, id, parsed.data.reason, { userId: access.user.id, mayRefund: access.canEdit && !!me?.twoStep }))
})
