import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { riskFail, riskHistory } from '../../../../utils/riskRegister'

/** GET /api/admin/risk-papers/:id — sys-admins only (#1125). Every change to a licence, a registration, a cover or a filing: what it was and is, by whom and why */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return riskHistory({ paper: routeId(event) }).catch(riskFail)
})
