import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isLive, organiserBySlug, organisersOn, photoAddress } from '../../utils/organiserData'
import { organiserTrips } from '../../utils/openTrips'
import { pageRef } from '../../utils/organiserShare'

/**
 * GET /api/organisers/:slug — an organiser's public page (#892, D415, D416):
 * their name, photo, line, who they take out, and the trips they chose to
 * list that people can still ask about, with each one's day, price a person
 * and places left. `ref`: what a booking made after seeing it says, so their
 * share finds them (#992). No number, email, net rate or traveller. A paused
 * organiser answers { paused: true } and nothing else; one not approved, and
 * everyone while organisers are off, is a 404. 120 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`organiser-read:${clientIp(event)}`, 120, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const none = () => createError({ statusCode: 404, statusMessage: 'Page not found' })
  const slug = String(getRouterParam(event, 'slug') ?? '')
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) throw none()
  const [o, on] = await Promise.all([organiserBySlug(slug), organisersOn()])
  if (!on || !o || o.status !== 'approved') throw none()
  setHeader(event, 'cache-control', 'no-store')
  if (!isLive(o, on)) return { paused: true as const }
  return { paused: false as const, name: o.name, slug: o.slug!, ref: await pageRef(o.id), photo: photoAddress(o), line: o.line ?? '', takes: o.takes ?? [], trips: (await organiserTrips(o, false)).map(({ listed: _l, ...t }) => t) }
})
