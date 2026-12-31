import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { addCategory } from '../../../../utils/atlas'

/** POST /api/admin/atlas/categories { name } — a new kind of experience, on the scouts' phones and the grid from now on (#1109, D454). Sys-admins */
const body = z.object({ name: z.string().max(200) }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Give it a name.' })
  return await addCategory(me.id, input.data.name)
})
