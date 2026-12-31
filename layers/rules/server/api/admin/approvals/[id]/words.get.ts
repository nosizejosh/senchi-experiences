import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { wordsToCopy } from '../../../../approvals/approvals'

/**
 * GET /api/admin/approvals/:id/words — an approved draft's words as they go
 * out, names and price put in, for the person who sends them (#1271, D491).
 * It sends nothing. Not approved, or out of date since: 409, with why. Sys-admins
 */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return wordsToCopy(id, me.id)
})
