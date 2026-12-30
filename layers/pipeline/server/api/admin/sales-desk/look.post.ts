import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { SALES_DESK_QUEUE } from '../../../utils/salesDesk'

/** POST /api/admin/sales-desk/look — looks now instead of waiting for the hour (#1096). The hour's own job does it, in its turn: 202 with its id. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const job = await (await usePgBoss()).send(SALES_DESK_QUEUE, {})
  setResponseStatus(event, 202)
  return { job }
})
