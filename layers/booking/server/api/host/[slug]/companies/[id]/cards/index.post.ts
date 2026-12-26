import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { saveCard } from '../../../../../../utils/corporate'
import { cardBody, corporateFail } from '../../../../../../utils/corporateRoute'

/**
 * POST /api/host/:slug/companies/:id/cards — adds a rate card (#63, D223):
 * owners and admins, or a sys-admin. Body: { validFrom, validTo, note?,
 * prices: [{ productId, unitPricePesewas }] }, prices per the product's own
 * unit, taxes included. At most System → Bookings' months, never overlapping the company's
 * other cards, only the host's products, never below what a product costs
 * us (422 names each with its lowest price). Its prices reach the company's
 * people at once, so it asks for two-step sign-in and `reason` (#779, D380).
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const parsed = cardBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the first and last day (YYYY-MM-DD) and a price for each product, in pesewas.' })
  try {
    return await saveCard(access.org.id, id, null, parsed.data, access.user.id, parsed.data)
  }
  catch (err) {
    corporateFail(err)
  }
})
