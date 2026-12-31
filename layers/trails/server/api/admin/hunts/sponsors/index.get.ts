import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { sponsorPage } from '../../../../utils/sponsorData'

/** GET /api/admin/hunts/sponsors — sys-admins (#1114): the sponsors, the hunts they are on, what each agreed to pay and its counts */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  setHeader(event, 'cache-control', 'no-store')
  return await sponsorPage()
})
