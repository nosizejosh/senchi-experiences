import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { contentFail, askContentAgain } from '../../../../../utils/contentQueue'

/** POST /api/admin/content-queue/items/:id/ask — asks for the yes again on one that was declined, ran out or was closed (#1101). Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  try { return await askContentAgain(id) }
  catch (err) { contentFail(err) }
})
