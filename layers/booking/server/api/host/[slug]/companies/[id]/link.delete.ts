import { requireHostAccess, routeId } from '../../../../../../../catalogue/server/utils/hostCatalogue'
import { endLink } from '../../../../../utils/companyLinks'
import { corporateFail } from '../../../../../utils/corporateRoute'

/**
 * DELETE /api/host/:slug/companies/:id/link — ends the company's booking link
 * at once (#585, D256): owners and admins, or a sys-admin. 409 when it has
 * none live. Another host's company is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  try {
    return await endLink(access.org.id, id, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
