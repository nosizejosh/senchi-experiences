import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { PLAYBOOKS_QUEUE } from '../../../playbooks/run'

/** POST /api/admin/playbooks/look — looks now instead of waiting for the hour (#1089). The hour's own job does it, in its turn: 202 with its id. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const job = await (await usePgBoss()).send(PLAYBOOKS_QUEUE, {})
  setResponseStatus(event, 202)
  return { job }
})
