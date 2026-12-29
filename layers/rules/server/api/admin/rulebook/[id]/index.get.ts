import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { oneRule } from '../../../../utils/rulebook'

/** GET /api/admin/rulebook/:id — sys-admins only (#1086). One rule (`R5`) to read and change, or `rulebook` for what level 2 asks first, with its history */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return oneRule(getRouterParam(event, 'id'))
})
