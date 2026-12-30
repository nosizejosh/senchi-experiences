import { requireSysAdmin } from '../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { checkBody, readCorrective } from '../../../../utils/correctiveActionBody'
import { answerCheck, correctiveFail } from '../../../../utils/correctiveActions'

/** POST /api/admin/corrective-actions/:id/check — it held, or it came back, which opens it again (#1126, D479). Sys-admins only */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  return answerCheck(id, await readCorrective(event, checkBody), me.id).catch(correctiveFail)
})
