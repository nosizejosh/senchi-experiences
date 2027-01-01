import { z } from 'zod'

const id = z.string().regex(/^[a-z][a-z-]{1,40}$/)
const share = z.union([z.literal(0), z.literal(50), z.literal(100)])
const body = z.strictObject({
  baseId: id, reachKm: z.number().int().min(0).max(100_000), comePercent: share, homePercent: share,
  routes: z.array(z.strictObject({ fromId: id, toId: id, bothWays: z.boolean(), prices: z.array(z.strictObject({ type: z.string().max(31), seats: z.number().int().min(1).max(500), pesewas: z.number().int().min(0).max(100_000_000) })).max(60) })).max(200),
  seenAt: z.iso.datetime().nullable(), reason: z.string().trim().max(300).optional()
})

/** PUT /api/org/ride-terms?slug= — change what trips cost (#1121, D531). Its owners and admins, with the version they read (409). A partner's waits for 82Brands; a host's own, once guests pay by it, asks for two-step sign-in and a reason (D292, D326). Places are towns from our own list, by id: never a point from the page */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireFleet(event, { write: true })
  return await saveTerms(org, await readFleetBody(event, body, 'Check what you typed'), user.id)
})
