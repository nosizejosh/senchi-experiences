import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { inStaySetup, renewUnitCode } from '../../../../../../utils/inStayHost'
import { said } from '../../../../../../utils/inStayRoute'

/** POST /api/host/:slug/in-stay/units/:product/code — owners and admins (#66, D310): a new code; the printed card stops working at once */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event, 'product')
  await said(() => renewUnitCode(access.org.id, id, access.user.id))
  return await inStaySetup(access.org.id)
})
