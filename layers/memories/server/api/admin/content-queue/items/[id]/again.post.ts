import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { contentFail, writeContentAgain } from '../../../../../utils/contentQueue'

/** POST /api/admin/content-queue/items/:id/again — the desk writes the words again, over ones nobody has said yes to (#1101). Sys-admins with two-step sign-in */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  try { return await writeContentAgain(id, me.id) }
  catch (err) { contentFail(err) }
})
