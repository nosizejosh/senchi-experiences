import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { closing, readRisk } from '../../../../utils/riskBody'
import { closePaper, riskFail } from '../../../../utils/riskRegister'

/** POST /api/admin/risk-papers/:id/close {closed, reason, basedOn} — sys-admins only (#1125). Closes a licence, a registration, a cover or a filing, or opens it again. Nothing is deleted */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  const { closed, reason, basedOn } = await readRisk(event, closing)
  return closePaper(id, closed, { by: me.id, reason, basedOn }).catch(riskFail)
})
