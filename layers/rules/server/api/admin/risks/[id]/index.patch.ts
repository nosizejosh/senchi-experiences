import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { changing, riskFields, readRisk } from '../../../../utils/riskBody'
import { changeRisk, riskFail } from '../../../../utils/riskRegister'

/** PATCH /api/admin/risks/:id — sys-admins only (#1125). Changes the fields sent, with a reason and the version read */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const { reason, basedOn, ...patch } = await readRisk(event, riskFields.partial().and(changing))
  return changeRisk(id, patch, { by: me.id, reason, basedOn }).catch(riskFail)
})
