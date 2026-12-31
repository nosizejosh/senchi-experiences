import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { ATLAS_DISCOVERY_QUEUE } from '../../../utils/atlasDiscovery'

/** POST /api/admin/atlas-leads/look — looks now instead of tonight (#1111). The night's own job does it, in its turn: 202 with its id. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const job = await (await usePgBoss()).send(ATLAS_DISCOVERY_QUEUE, {})
  setResponseStatus(event, 202)
  return { job }
})
