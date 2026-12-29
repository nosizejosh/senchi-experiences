import { z } from '../../../../../../shared/app/utils/zod'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { mergeEntries } from '../../../../utils/atlas'

/** POST /api/admin/atlas/:id/merge { into } — the two are one experience; undone by apart.post.ts (#1109, D453). Sys-admins */
const body = z.object({ into: z.uuid() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Choose the entry it is the same as.' })
  return await mergeEntries(me.id, id, input.data.into)
})
