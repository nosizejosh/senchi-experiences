import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { changing, readRisk } from '../../../../utils/riskBody'
import { reviewRisk, riskFail } from '../../../../utils/riskRegister'

/** POST /api/admin/risks/:id/review {basedOn} — sys-admins only (#1125). Looked at today, with nothing to change */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const { basedOn } = await readRisk(event, changing)
  return reviewRisk(id, { by: me.id, basedOn }).catch(riskFail)
})
