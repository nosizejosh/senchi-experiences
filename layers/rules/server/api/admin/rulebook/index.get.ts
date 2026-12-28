import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { theRulebook } from '../../../utils/rulebook'

/** GET /api/admin/rulebook — sys-admins only (#1086, D430). Every business rule with its limits, levels, owner and where it stands */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return theRulebook()
})
