import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { changeCategory } from '../../../../utils/atlas'

/** PATCH /api/admin/atlas/categories/:key { name?, retired? } — renames a kind, retires it or brings it back (#1109, D454). Sys-admins */
const body = z.object({ name: z.string().max(200).optional(), retired: z.boolean().optional() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Give it a name.' })
  return await changeCategory(me.id, getRouterParam(event, 'key') ?? '', input.data)
})
