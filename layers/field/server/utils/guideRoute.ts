import type { H3Event } from 'h3'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'

/** An address on the guide as a route takes it */
export const guideParam = (event: H3Event) => { const s = getRouterParam(event, 'slug') ?? ''; return /^[a-z0-9-]{1,80}$/.test(s) ? s : '' }
/** The guide's public reads: never kept, since a place can leave it at any moment, and held to so many a minute each, so nobody copies it out quickly (#1128) */
export function guideRead(event: H3Event) {
  setHeader(event, 'cache-control', 'no-store')
  if (!allowRequest(`guide:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Try again in a minute.' })
}
export const notOnGuide = () => createError({ statusCode: 404, statusMessage: 'That isn\'t on the guide' })
