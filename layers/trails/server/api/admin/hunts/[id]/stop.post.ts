import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { z } from '../../../../../../shared/app/utils/zod'
import { stopHunt } from '../../../../utils/huntData'

const body = z.object({ reason: z.string().max(300) }).strict()

/** POST /api/admin/hunts/:id/stop — a sys-admin calls a hunt off, before or while it's on (#934). The players read the reason; audited `hunt.stopped` */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  const p = body.safeParse(await readBody(event).catch(() => null))
  if (!p.success || !/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 400, statusMessage: 'Say why it is called off.' })
  await stopHunt(id, p.data.reason, user.id)
  return { ok: true }
})
