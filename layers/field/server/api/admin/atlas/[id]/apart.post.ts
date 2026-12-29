import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { separate } from '../../../../utils/atlas'

/** POST /api/admin/atlas/:id/apart { from } — they are two things: undoes a merge, or puts a suggestion away for good (#1109, D453). Sys-admins */
const body = z.object({ from: z.uuid() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose the entry it isn\'t.' })
  return await separate(me.id, id, input.data.from)
})
