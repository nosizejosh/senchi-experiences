import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { latestMeasures } from '../../../measures/series'

/** GET /api/admin/measures — sys-admins only (#1087, D431). The latest answer of every measure the rules test: its day, its parts, and why one has no value */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return { measures: await latestMeasures() }
})
