import { z } from 'zod'

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const body = z.object({ from: day, to: day })

/** POST /api/partner/:slug/products/:id/closed — close one of the partner's products from one day to another, at once and the host told (#745, D325); bookings already made stay. Its owners and admins */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireListingAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Choose the first and the last day' })
  return { canEdit: true, ...await closePartnerDates(org, routeId(event), parsed.data, user.id) }
})
