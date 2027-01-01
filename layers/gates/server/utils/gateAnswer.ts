import type { H3Event } from 'h3'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { publicGate, type PublicGate } from './gates'

const SLUG = /^[a-z0-9-]{2,80}$/
/** The public gate an address names, limited and refused the same way by its answer and its picture */
export async function publicGateAt(event: H3Event): Promise<PublicGate> {
  if (!allowRequest(`gate:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const [business, one] = [getRouterParam(event, 'business') ?? '', getRouterParam(event, 'product')]
  const found = SLUG.test(business) && (one === undefined || SLUG.test(one)) ? await publicGate(business, one ?? null) : null
  if (!found) {
    setHeader(event, 'cache-control', 'no-store')
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }
  return found
}
export async function answerPublicGate(event: H3Event): Promise<PublicGate> {
  const found = await publicGateAt(event)
  // Always asked again: a gate that moved, or went off sale, is told at once
  setHeader(event, 'cache-control', 'no-cache')
  return found
}
