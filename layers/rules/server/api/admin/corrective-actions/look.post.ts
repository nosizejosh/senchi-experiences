import { usePgBoss } from '~~/server/plugins/pgboss'
import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { CORRECTIVE_QUEUE } from '../../../utils/correctiveActionLook'

/** POST /api/admin/corrective-actions/look — looks now instead of waiting for the hour, at the rules and the security scan too (#1126). The hour's own job does it, in its turn: 202 with its id. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const job = await (await usePgBoss()).send(CORRECTIVE_QUEUE, { all: true })
  setResponseStatus(event, 202)
  return { job }
})
