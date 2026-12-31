import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { starterOffice } from '../../../utils/starter'

/** GET /api/admin/starter — how many starter places wait by what they are for and by region, what became of the rest, how the last import went, and the places scouts proved (#1306, D482). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await starterOffice()
})
