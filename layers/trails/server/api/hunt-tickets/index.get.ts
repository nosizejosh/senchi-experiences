import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { publicHunt } from '../../utils/huntCard'

/**
 * GET /api/hunt-tickets?product=<slug> — public (#1114, D517): the hunt on
 * sale as this product, as its page says it: the day, how many have a ticket,
 * the least it needs, the places left and what happens if it falls short.
 * `{ hunt: null }` for any other product, or with the switch off. No price is
 * here: it is the product's own. 120 a minute per address. Not cached: the
 * count is what people come back to see.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`hunt-tickets:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'no-store')
  const slug = String(getQuery(event).product ?? '')
  return { hunt: PUBLIC_SLUG.test(slug) ? await publicHunt(slug) : null }
})
