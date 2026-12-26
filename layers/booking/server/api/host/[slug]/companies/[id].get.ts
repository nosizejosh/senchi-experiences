import { requireHostAccess, routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { creditOf } from '../../../../utils/credit'
import { linkOf } from '../../../../utils/companyLinks'
import { getAccount } from '../../../../utils/corporate'
import { cardHistory } from '../../../../utils/rateCards'
import { corporateFail } from '../../../../utils/corporateRoute'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { COMPANY_RULES } from '../../../../../shared/utils/companyRules'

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
    // Credit terms (#583, D254): owners and admins see them; only a sys-admin grants them
    const credit = access.canEdit ? await creditOf(out.account.id) : null
    // Its booking link's last day (#585, D256), for owners and admins: never the token, which isn't kept
    const link = access.canEdit ? await linkOf(out.account.id) : null
    return { ...out, account: { ...out.account, billingEmail: access.canEdit ? out.account.billingEmail : null }, canEdit: access.canEdit, credit, canGrantCredit: isSystemAdmin(access.user.role), link, /** What its agreed prices were, who changed them and why (#779, D380) */ priceHistory: await cardHistory(out.account.id), /** The bounds the page says: a card's months, credit's days and limits, an allowance (System → Bookings, #663) */ bounds: await rulesNow(COMPANY_RULES) }
  }
  catch (err) {
    corporateFail(err)
  }
})
