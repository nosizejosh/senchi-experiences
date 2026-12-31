import { routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { requireFileAdmin } from '../../../../../../../files/server/utils/orgFiles'
import { contentFail, pictureToDownload } from '../../../../../utils/contentQueue'

/** GET /api/admin/content-queue/items/:id/picture — an approved picture as a file, its name saying where AI was used (#1101, D513). 409 until somebody said yes, or once its owner took it back. Sys-admins with two-step sign-in; never cached */
export default defineEventHandler(async (event) => {
  const me = await requireFileAdmin(event, { twoStep: true })
  const id = routeId(event)
  try {
    const p = await pictureToDownload(id, me.id)
    setHeaders(event, { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-disposition': `attachment; filename="${p.name}"`, 'content-length': p.bytes.length })
    return p.bytes
  }
  catch (err) { contentFail(err) }
})
