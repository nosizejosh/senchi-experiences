import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { ACTIVITY_PAGE } from '../../../utils/activityFeed'
import { platformFeed, platformOrgs } from '../../../utils/platformFeed'
import { platformQuery } from '../../../utils/platformQuery'

/**
 * GET /api/admin/activity?q=&kind=&who=&outcome=&level=&org=&from=&to=&after=
 * — System → Activity (#1036, D426): everything that happened, newest first,
 * fifty lines at a time, for the page and for support tools. `q` pulls a story
 * by a booking code, a payment reference, Paystack's own number, a request, a
 * job run or a notice. Sys-admins only: this is every organisation's.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const { after, ...filter } = platformQuery(getQuery(event))
  const [feed, organizations] = await Promise.all([platformFeed(filter, { limit: ACTIVITY_PAGE, after }), platformOrgs()])
  return { ...feed, organizations }
})
