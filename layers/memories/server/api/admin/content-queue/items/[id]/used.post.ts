import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { contentFail, markContentUsed } from '../../../../../utils/contentQueue'

/** POST /api/admin/content-queue/items/:id/used — a person says they posted it, or gave the kit to the partner (#1101). Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  try { return await markContentUsed(id, me.id) }
  catch (err) { contentFail(err) }
})
