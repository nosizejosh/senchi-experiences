import { z } from 'zod'

const body = z.object({ declare: z.literal(true) })

/** POST /api/partner/:slug/listings/:id/submit — send it to the host, who is emailed (#138, D292); 422 with what is missing. `declare`: the price is the partner's own, and what it says is true */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireListingAccess(event, { write: true })
  if (!body.safeParse(await readBody(event).catch(() => null)).success) throw createError({ statusCode: 400, statusMessage: 'Tick that this is right and the price is yours' })
  return await submitListing(org, routeId(event), user.id)
})
