import { z } from '../../../../../../../../shared/app/utils/zod'
import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../../../payments/server/utils/requireSysAdmin'
import { recordPaper } from '../../../../../../utils/verifyChecks'

/** POST /api/admin/verify/:id/papers/:photoId/record — a confirmed paper becomes the partner's check (#1346, D166): its photo in the host's Files, the kind and day as they were confirmed, seen on the day of the test. The request names none of them. `seen`: when what the page showed was confirmed */
const body = z.object({ seen: z.iso.datetime() }).strict()
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Confirm what the paper is first.' })
  return await recordPaper(me.id, routeId(event), routeId(event, 'photoId'), input.data.seen)
})
