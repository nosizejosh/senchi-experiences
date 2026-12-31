import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { contentFail, photoToSee } from '../../../../../utils/contentQueue'

/** GET /api/admin/content-queue/photos/:id — one photo its owner allowed, to look at (`?small=1`: the wall's copy). 404 for any other, whether or not it is there. Sys-admins with two-step sign-in; never cached */
export default defineEventHandler(async (event) => {
  await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  try {
    const p = await photoToSee(id, getQuery(event).small === '1')
    setHeaders(event, { 'content-type': p.type, 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-disposition': `inline; filename="${p.name}"`, 'content-length': p.bytes.length })
    return p.bytes
  }
  catch (err) { contentFail(err) }
})
