import { allowRequest } from '~~/server/utils/rateLimit'
import { routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../../../payments/server/utils/requireSysAdmin'
import { readPaper } from '../../../../../../utils/packReadingPapers'

/** POST /api/admin/verify/:id/papers/:photoId/read — the Supply desk reads the kind and the last day off a paper's photo (#1104, D489): a suggestion, or why there is none. Confirms nothing */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!allowRequest(`pack-paper:${me.id}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'That is a lot of papers at once. Wait a minute.' })
  return await readPaper(me.id, routeId(event), routeId(event, 'photoId'))
})
