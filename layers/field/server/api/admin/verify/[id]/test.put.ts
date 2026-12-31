import { z } from '../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { bookTest } from '../../../../utils/verify'

/** PUT /api/admin/verify/:id/test — the day somebody goes to try it, and who. Never the scout who brought the partner */
const body = z.object({ day: z.string().max(10), tester: z.uuid() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'One of those answers can\'t be read. Reload the page and try again.' })
  return await bookTest(me.id, routeId(event), input.data)
})
