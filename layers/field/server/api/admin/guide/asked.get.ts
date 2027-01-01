import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { guideAsked } from '../../../utils/guide'

/** GET /api/admin/guide/asked — how many people asked to be told of each atlas entry, and which are wanted (#1128, D516). Counts alone. Sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  const { entries, days } = await guideAsked()
  return { entries, days }
})
