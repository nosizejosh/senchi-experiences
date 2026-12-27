import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { openReport } from '../../../../utils/aroundReports'

/** GET /api/admin/around/reports/:id — sys-admins only (#982, D409): one report and its chat. Each opening is in the event log */
export default defineEventHandler(async (event) => {
  const admin = await requireSysAdmin(event)
  const id = getRouterParam(event, 'id') ?? ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setHeader(event, 'cache-control', 'no-store')
  return await openReport(id, admin.id)
})
