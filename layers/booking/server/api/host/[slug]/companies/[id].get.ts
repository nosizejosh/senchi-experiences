import { requireHostAccess, routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { getAccount } from '../../../../utils/corporate'
import { corporateFail } from '../../../../utils/corporateRoute'

/**
 * GET /api/host/:slug/companies/:id — one company (#63, D223): its details,
 * its rate cards with their prices and each product's floor, the host's
 * published products a card can price, and its invoices. Members read; the
 * billing email only for owners and admins. Another host's company is 404.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event)
  try {
    const out = await getAccount(access.org.id, routeId(event))
    setHeader(event, 'cache-control', 'private, no-store')
    return { ...out, account: { ...out.account, billingEmail: access.canEdit ? out.account.billingEmail : null }, canEdit: access.canEdit }
  }
  catch (err) {
    corporateFail(err)
  }
})
