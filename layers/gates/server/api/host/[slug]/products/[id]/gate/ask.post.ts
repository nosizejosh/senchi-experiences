import { allowRequest } from '~~/server/utils/rateLimit'
import { z } from '../../../../../../../../shared/app/utils/zod'
import { requireHostAccess, routeId } from '../../../../../../../../catalogue/server/utils/hostCatalogue'
import { askForGate } from '../../../../../../utils/gateAsk'

/**
 * POST /api/host/:slug/products/:id/gate/ask — a link to pin this gate
 * (#1307, D484, D485): the host's owners and admins. `send`: to the partner's
 * number on file, by WhatsApp or a text through the outbox; the request
 * never says who gets it or what it says. Otherwise the link is only made, to
 * open on a phone. Six an hour for a product.
 */
const body = z.object({ send: z.boolean() }).strict()
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const id = routeId(event)
  const input = body.safeParse(await readBody(event).catch(() => null))
  if (!input.success) throw createError({ statusCode: 400, statusMessage: 'Reload the page and try again.' })
  if (!allowRequest(`gate-ask:${id}`, 6, 3_600_000)) throw createError({ statusCode: 429, statusMessage: 'They have been asked a few times this hour. Try again later.' })
  setHeader(event, 'cache-control', 'private, no-store')
  return await askForGate(org, id, { userId: user.id }, input.data)
})
