import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { playbooksNow } from '../../../playbooks/run'

/** GET /api/admin/playbooks — the playbooks with their switch and level, and their tasks: what waits, what stands, what was (#1089, D449). Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return playbooksNow()
})
