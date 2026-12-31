import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { agreementOffice } from '../../../utils/agreementOffice'

/** GET /api/admin/agreements — every partner agreement signed on a phone, what waits for us, and scouts' own numbers (#1105, D506). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await agreementOffice()
})
