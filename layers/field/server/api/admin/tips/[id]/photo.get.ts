import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { sendFieldPhoto } from '../../../../../../files/server/utils/fieldPhoto'
import { tipPhoto } from '../../../../utils/tips'

/** GET /api/admin/tips/:id/photo — the photo that came with it, for sys-admins */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return await sendFieldPhoto(event, await tipPhoto(routeId(event)))
})
