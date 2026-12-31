import { requireSysAdmin } from '../../../../../../../payments/server/utils/requireSysAdmin'
import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { readCorrective, reviewBody } from '../../../../../utils/correctiveActionBody'
import { correctiveFail, finishReview } from '../../../../../utils/correctiveActions'

/** POST /api/admin/corrective-actions/reviews/:id/done — records with one cause were looked at together, and what was found (#1126). Sys-admins only */
export default defineEventHandler(async (event) => {
  const me = await requireSysAdmin(event)
  const id = routeId(event)
  return finishReview(id, (await readCorrective(event, reviewBody)).words, me.id).catch(correctiveFail)
})
