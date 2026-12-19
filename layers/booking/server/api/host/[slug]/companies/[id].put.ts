import { requireHostAccess, routeId } from '../../../../../../catalogue/server/utils/hostCatalogue'
import { saveAccount } from '../../../../utils/corporate'
import { corporateFail, companyBody } from '../../../../utils/corporateRoute'

/**
 * PUT /api/host/:slug/companies/:id — changes a company's details or marks
 * it inactive (#63, D223): owners and admins, or a sys-admin. Bookings and
 * invoices keep it; an inactive company can't be named on a new booking.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = companyBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the company\'s name, and if you like its address, TIN, billing email and notes.' })
  try {
    return await saveAccount(access.org.id, id, parsed.data, access.user.id)
  }
  catch (err) {
    corporateFail(err)
  }
})
