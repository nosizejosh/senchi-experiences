import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { PLAN_REQUEST_HELP, planDay, planRequest } from '../../../../catalogue/server/utils/planQuote'
import { v1Quote } from '../../../../catalogue/shared/utils/apiV1'
import { startingStatus } from '../../../shared/utils/holds'

/**
 * POST /api/v1/quotes — public, the agent path's first step (#119, D34, D85).
 * The same pricing as the planner (`planDay()`, D39): the request says which
 * occasion, when, how many and which stops; every amount comes from the
 * database. Nothing is held. Mapped by `v1Quote()` field by field.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`quote:${clientIp(event)}`, 60, 60_000)) {
    setResponseHeader(event, 'Retry-After', 60)
    throw createError({ statusCode: 429, statusMessage: 'Too many quotes from this address. Wait a minute and try again.' })
  }
  // Offer codes are for the guest site; the v1 spec doesn't carry them (#275)
  const parsed = planRequest.omit({ code: true }).safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: PLAN_REQUEST_HELP })
  const { theme, policy, quote, products } = await planDay(parsed.data)
  setHeader(event, 'cache-control', 'no-store')
  return v1Quote({
    theme: theme.slug,
    quote,
    policy,
    ownTerms: quote.lines.flatMap(l => products.get(l.product)?.ownTerms ? [{ product: l.product, refundTiers: products.get(l.product)!.ownTerms! }] : []),
    needsQuote: startingStatus(quote, theme.bookingMode) === 'requested'
  }, geoSite(event).origin)
})
