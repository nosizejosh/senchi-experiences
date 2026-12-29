import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { riskFields, readRisk } from '../../../utils/riskBody'
import { addRisk, riskFail } from '../../../utils/riskRegister'

/** POST /api/admin/risks — sys-admins only (#1125, D447). Adds a risk to the register */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const input = await readRisk(event, riskFields)
  return addRisk(input, me.id).catch(riskFail)
})
