import { allowRequest } from '~~/server/utils/rateLimit'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { draftListing } from '../../../../utils/packReading'

/** POST /api/admin/verify/:id/draft — the Supply desk drafts a listing from the partner's words (#1104, D457): a suggestion to read, or why there is none. Changes no product, price or answer */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  if (!allowRequest(`pack-draft:${me.id}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'That is a lot of drafts at once. Wait a minute.' })
  return await draftListing(me.id, routeId(event))
})
