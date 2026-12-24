import { z } from 'zod'

const body = z.union([z.object({ partnershipId: z.uuid() }), z.object({ productId: z.uuid() })])

/** POST /api/partner/:slug/listings — start a new listing for a host, or a change to one of the partner's products (the open one, if there is one) (#138, D292). Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireListingAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose a host or a product' })
  return await startListing(org.id, parsed.data, user.id)
})
