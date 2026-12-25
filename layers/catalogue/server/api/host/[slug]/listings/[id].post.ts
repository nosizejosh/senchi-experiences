import { z } from 'zod'

const note = z.string().trim().min(10).max(1000)
/** When the one they read was sent, so an answer never lands on another */
const readAt = z.iso.datetime()
const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept'), readAt, needsLicence: z.boolean().optional(), note: z.string().trim().max(1000).optional(), reason: z.string().trim().max(300).optional(), guestPriceSeen: z.number().int().nullable().optional() }),
  z.object({ action: z.literal('changes'), readAt, note }),
  z.object({ action: z.literal('decline'), readAt, note })
])

/**
 * POST /api/host/:slug/listings/:id — the host answers a partner's listing
 * (#138, D292). Accepting a new one makes a draft product, never one on sale;
 * accepting a change writes it to the product, and one that moves the price
 * needs two-step sign-in, a reason and the guest price they read (409 if it
 * moved since, #710). The host's owners and admins;
 * the partner is emailed.
 */
export default defineEventHandler(async (event) => {
  const { org, user } = await requireHostAccess(event, { write: true })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Say why in at least 10 characters to send it back or decline it' })
  return await decideListing(org, routeId(event), parsed.data, user.id)
})
