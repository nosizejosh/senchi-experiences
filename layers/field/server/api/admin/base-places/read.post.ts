import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { startBaseRead } from '../../../utils/baseRead'

/** POST /api/admin/base-places/read — starts reading PlacesGH's list, in the background (#1306, D482). 409 while one is going on. Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  return await startBaseRead(me.id)
})
