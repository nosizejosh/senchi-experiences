import { z } from 'zod'
import { allowRequest } from '~~/server/utils/rateLimit'

const id = z.string().regex(/^[a-z][a-z-]{1,40}$/)
const body = z.strictObject({ baseId: id, fromId: id, toId: id })

/** POST /api/org/ride-terms/roads?slug= — the kilometres of a trip an owner tries on its page, from its base and back (#1121). Its members. Measured as a guest's is, so the sum on the page is the one a guest's price comes from */
export default defineEventHandler(async (event) => {
  const { user } = await requireFleet(event)
  if (!allowRequest(`ride-roads:${user.id}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Wait a minute.' })
  const { baseId, fromId, toId } = await readFleetBody(event, body, 'Choose three places')
  const [base, from, to] = await Promise.all([ownTown(baseId), ownTown(fromId), ownTown(toId)])
  if (!base || !from || !to) throw createError({ statusCode: 422, statusMessage: 'Choose each place from the list.' })
  const { roads, by } = await rideRoads(base, from, to)
  return { base, from, to, roads, by }
})
