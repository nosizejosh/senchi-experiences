import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { theOwners } from '../../../utils/correctiveActions'

/** GET /api/admin/corrective-actions/owners — who has the records of each kind (#1126). Sys-admins only */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return theOwners()
})
