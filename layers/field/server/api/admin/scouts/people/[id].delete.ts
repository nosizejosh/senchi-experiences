import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { removeScout } from '../../../../utils/scoutOffice'

/** DELETE /api/admin/scouts/people/:id — ends someone's scouting at once; their prospects stay (#1102, D441) */
export default defineEventHandler(async (event) => {
  const user = await requireSysAdmin(event)
  return await removeScout(user.id, routeId(event))
})
