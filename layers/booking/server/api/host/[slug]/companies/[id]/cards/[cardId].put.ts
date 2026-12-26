import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { saveCard } from '../../../../../../utils/corporate'
import { cardBody, corporateFail } from '../../../../../../utils/corporateRoute'

/**
 * PUT /api/host/:slug/companies/:id/cards/:cardId — changes a rate card's
 * dates, note or prices (#63, D223), with the same checks as adding one.
 * New prices or days ask for two-step sign-in, `reason` and `seenAt`, the
 * card's `updatedAt` as read (#779, D380); a new note doesn't.
 * Quotes already sent keep their prices: a card only starts a quote.
 */
export default defineEventHandler(async (event) => {
  const access = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const cardId = routeId(event, 'cardId')
  const parsed = cardBody.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give the first and last day (YYYY-MM-DD) and a price for each product, in pesewas.' })
  try {
    return await saveCard(access.org.id, id, cardId, parsed.data, access.user.id, parsed.data)
  }
  catch (err) {
    corporateFail(err)
  }
})
