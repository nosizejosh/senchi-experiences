import { requirePartnerAccess } from '../../../../../../booking/server/utils/partnerPortal'
import { partnerKitPicture } from '../../../../utils/contentQueuePartner'

/** GET /api/partner/:slug/launch-kit/picture — its picture as a file, whose name says where AI was used (#1364, D513). 404 once the kit can't be used. Its owners and admins; never cached */
export default defineEventHandler(async (event) => {
  const { org, user } = await requirePartnerAccess(event, { answer: true })
  const p = await partnerKitPicture(org.id, user.id)
  if (!p) throw createError({ statusCode: 404, statusMessage: 'This kit can\'t be used any more. Reload the page.' })
  setHeaders(event, { 'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store', 'content-disposition': `attachment; filename="${p.name}"`, 'content-length': p.bytes.length })
  return p.bytes
})
