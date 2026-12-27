import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { approvedOrganisers } from '../../../utils/organiserData'

/** GET /api/admin/organisers — the approved tour organisers, their open trips and whether each is paused (#892, D415). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return { organisers: await approvedOrganisers() }
})
