import { requireSysAdmin } from '../../../../../payments/server/utils/requireSysAdmin'
import { contentFail, contentQueuePage } from '../../../utils/contentQueue'

/** GET /api/admin/content-queue — photos guests allowed, new partners without a kit, and what is being written, waits or is ready (#1101, D512, D513). Sys-admins */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'private, no-store')
  try { return await contentQueuePage(me.id) }
  catch (err) { contentFail(err) }
})
