import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { baseOffice } from '../../../utils/basePlaces'

/** GET /api/admin/base-places — how many starter places we hold, and when PlacesGH's list was last read (#1306). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  return await baseOffice()
})
