import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { paperFields, readRisk } from '../../../utils/riskBody'
import { addPaper, riskFail } from '../../../utils/riskRegister'

/** POST /api/admin/risk-papers — sys-admins only (#1125, D447). Adds a licence, a registration, a cover or a filing to the register */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const input = await readRisk(event, paperFields)
  return addPaper(input, me.id).catch(riskFail)
})
