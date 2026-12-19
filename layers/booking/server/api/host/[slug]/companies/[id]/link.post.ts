import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { geoSite } from '../../../../../../../catalogue/server/utils/geoRecords'
import { makeLink } from '../../../../../utils/companyLinks'
import { corporateFail } from '../../../../../utils/corporateRoute'

/**
 * POST /api/host/:slug/companies/:id/link — makes the company's booking link
 * (#585, D256), ending any other: owners and admins, or a sys-admin. Answers
 * { url, expiresOn } once; only the token's hash is kept. Another host's
 * company is 404; an inactive one 409.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  try {
    setHeader(event, 'cache-control', 'no-store')
    return await makeLink(access.org.id, id, geoSite(event).origin, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
