import { requireHostAccess } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { hostRatings } from '../../../../utils/ratings'
import { repliesFor } from '../../../../utils/reviewReplyWork'

/** GET /api/host/:slug/ratings — what guests said about this host's stops (#742, D334), words waiting to be read first. The host's members and sys-admins */
export default defineEventHandler(async (event) => {
  const { org, canEdit, user } = await requireHostAccess(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { canEdit, canLeaveOut: isSystemAdmin(user.role), replies: await repliesFor(org.id), ...(await hostRatings(org.id)) }
})
