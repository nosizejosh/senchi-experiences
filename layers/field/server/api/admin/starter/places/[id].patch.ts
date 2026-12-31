import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { changeOurs } from '../../../../utils/starter'

/** PATCH /api/admin/starter/places/:id { name?, use?, off? } — puts one of ours right, takes it off for guests and scouts, or puts it back (#1306, D481). Its pin is a scout's to move. Sys-admins */
const body = z.object({ name: z.string().max(400).optional(), use: z.string().max(20).optional(), off: z.boolean().optional() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = z.uuid().safeParse(getRouterParam(event, 'id'))
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!id.success || !input.success) throw createError({ statusCode: 400, statusMessage: 'Something is missing. Check it and try again.' })
  return await changeOurs(me.id, id.data, input.data)
})
