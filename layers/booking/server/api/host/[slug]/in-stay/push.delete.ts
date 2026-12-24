import { and, eq, isNull } from 'drizzle-orm'
import { z } from '../../../../../../shared/app/utils/zod'
import { hostPush } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'

/** DELETE /api/host/:slug/in-stay/push — the host's members (#66, D286): this phone, the caller's own, is told no more; its address and keys are cleared */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Which phone?' })
  await getAdminDB().update(hostPush).set({ endedAt: new Date(), endedWhy: 'off', endpoint: '', p256dh: '', auth: '' }).where(and(eq(hostPush.organizationId, access.org.id), eq(hostPush.userId, access.user.id), eq(hostPush.endpoint, parsed.data.endpoint), isNull(hostPush.endedAt)))
  return { on: false }
})
