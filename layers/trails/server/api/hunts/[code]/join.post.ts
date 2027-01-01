import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { z } from '../../../../../shared/app/utils/zod'
import { readEntry, takeSeat } from '../../../utils/huntEntry'

const body = z.object({ name: z.string().max(80), adult: z.string().max(40), as: z.string().uuid().optional() }).strict()

/**
 * POST /api/hunts/:code/join — takes a place on a booking's tickets (#1336,
 * D524), by the booking's own link. { name, adult, as? }: what their team
 * calls them, and the version of the 18-and-over words they said yes to
 * (D383); `as` takes over a place taken before, once every ticket is in.
 * Answers { token }, which the phone keeps. No number or email is asked for.
 * 10 a minute per address and per link.
 */
export default defineEventHandler(async (event) => {
  const code = String(getRouterParam(event, 'code') ?? '')
  setHeader(event, 'cache-control', 'no-store')
  if (!allowRequest(`hunt-join:${clientIp(event)}`, 10, 60_000) || !allowRequest(`hunt-join-link:${code.slice(0, 40)}`, 10, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Please wait a minute.' })
  const entry = await readEntry(code)
  if (!entry) throw createError({ statusCode: 404, statusMessage: 'There is no hunt here.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'I didn\'t understand that.' })
  return await takeSeat(entry, parsed.data)
})
