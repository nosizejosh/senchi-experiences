import type { H3Event } from 'h3'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { BookingError } from './submitBooking'
import { stayByPass, unitByCode } from './inStayOrders'

/** Runs a route's work, saying our own refusals as they are; anything else is a 500 with nothing about the guest */
export async function said<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  }
  catch (e) {
    if (e instanceof BookingError) throw createError({ statusCode: e.statusCode, statusMessage: e.message, data: e.data })
    throw e
  }
}

/** The flat in the address of a public in-stay route (#66, D310), inside a limit per address; a code nobody has, or one switched off, is 404 */
export async function stayUnitOf(event: H3Event, limit: { key: string, max: number }) {
  if (!allowRequest(`in-stay-${limit.key}:${clientIp(event)}`, limit.max, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  setHeader(event, 'cache-control', 'no-store')
  const unit = await unitByCode(String(getRouterParam(event, 'code') ?? '').toUpperCase())
  if (!unit) throw createError({ statusCode: 404, statusMessage: 'This card isn\'t in use' })
  return unit
}

/** The flat and the stay a phone's pass names (`x-stay-pass`); without a good one, 401 */
export async function stayOfRequest(event: H3Event, limit: { key: string, max: number }) {
  const unit = await stayUnitOf(event, limit)
  return { unit, stay: await said(() => stayByPass(unit, getHeader(event, 'x-stay-pass')?.slice(0, 200) ?? '')) }
}
