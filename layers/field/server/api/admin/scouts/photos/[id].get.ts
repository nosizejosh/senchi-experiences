import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { sendFieldPhoto } from '../../../../../../files/server/utils/fieldPhoto'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { officePhoto } from '../../../../utils/scoutOffice'

/** GET /api/admin/scouts/photos/:id — any prospect's photo, for sys-admins (#1103, D444) */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  return await sendFieldPhoto(event, await officePhoto(routeId(event)))
})
