import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { contentFail, takeContentOut } from '../../../../../utils/contentQueue'

/** POST /api/admin/content-queue/items/:id/out — out of the queue, words and all; a photo stays in its album (#1101). Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  try { return await takeContentOut(id, me.id) }
  catch (err) { contentFail(err) }
})
