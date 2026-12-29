import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { closing, readRisk } from '../../../../utils/riskBody'
import { closeRisk, riskFail } from '../../../../utils/riskRegister'

/** POST /api/admin/risks/:id/close {closed, reason, basedOn} — sys-admins only (#1125). Closes a risk, or opens it again. Nothing is deleted */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const { closed, reason, basedOn } = await readRisk(event, closing)
  return closeRisk(id, closed, { by: me.id, reason, basedOn }).catch(riskFail)
})
