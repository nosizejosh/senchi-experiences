import { guestTrail } from '../../utils/trailData'

/**
 * GET /api/trails/:slug — public (#128, D306): a published product's
 * published trail, whole, so a phone can keep it for a walk with no signal.
 * ?preview=1 shows the draft to a sys-admin and to the host's and partner's
 * own people, never cached. Takes nothing about where the guest is.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug') ?? ''
  const found = /^[a-z0-9-]{2,60}$/.test(slug) ? await guestTrail(event, slug) : null
  if (!found) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (found.draft) setHeader(event, 'cache-control', 'private, no-store')
  return found
})
