import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { bookingByLink } from '../../../../../booking/server/utils/bookingByLink'
import { aroundAct, aroundView } from '../../../utils/aroundData'

const ID = z.string().uuid()
const upsPicked = z.array(z.string().max(20)).max(10)
const act = z.discriminatedUnion('do', [
  z.object({ do: z.literal('on'), adult: z.string().max(20), firstName: z.string().max(80), ups: upsPicked, daysBefore: z.number().int().min(0).max(14) }).strict(),
  z.object({ do: z.literal('ups'), ups: upsPicked }).strict(),
  z.object({ do: z.literal('off') }).strict(),
  z.object({ do: z.literal('open'), stop: ID, up: z.string().max(20), seats: z.number().int().min(1).max(10) }).strict(),
  z.object({ do: z.literal('close'), table: ID }).strict(),
  z.object({ do: z.literal('ask'), table: ID }).strict(),
  z.object({ do: z.literal('withdraw'), ask: ID }).strict(),
  z.object({ do: z.literal('answer'), ask: ID, yes: z.boolean() }).strict()
])

/**
 * POST /api/bookings/:code/around — what a guest does in People around (#935,
 * D387): { token, act }. Turns it on (with the version of the 18-and-over
 * words they said yes to) or off, changes what they're up for, opens or
 * closes a table, asks for a seat, takes an ask back, says yes or no.
 * Answers with the page as it now is. 30 a minute per booking.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`around-ip:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const raw = await readBody<{ token?: unknown, act?: unknown }>(event).catch(() => null)
  // The link first: a wrong one is 404 whatever else is sent
  const id = await bookingByLink(event, raw?.token)
  if (!allowRequest(`around-act:${id}`, 30, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Slow down a little and try again.' })
  const parsed = act.safeParse(raw?.act)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'I didn\'t understand that.' })
  setHeader(event, 'cache-control', 'no-store')
  await aroundAct(id, parsed.data)
  return await aroundView(id)
})
