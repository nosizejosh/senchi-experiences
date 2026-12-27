import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { reportList } from '../../../../utils/aroundReports'

/** GET /api/admin/around/reports — sys-admins only (#982, D409): the reports waiting to be read, and those that were. No words of a chat: opening one is its own, audited route */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return await reportList()
})
