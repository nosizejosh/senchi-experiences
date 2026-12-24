import { isTenantSignupEnabled } from '../../utils/tenantSignup'
import { getAuthSession } from '../../utils/auth'
import { clientIp } from '../../utils/rateLimit'
import { slugProblem } from '../../utils/orgSlug'

/**
 * GET /api/org/check-slug?slug= — whether an organisation may use an address,
 * for the sign-up and organisation forms. Public while self sign-up is open;
 * otherwise only for someone signed in (#68). Answers yes or no and why, never
 * whose it is; 60 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!isTenantSignupEnabled() && !(await getAuthSession(event).catch(() => null))?.user) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!allowRequest(`check-slug:${clientIp(event)}`, 60, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many tries. Wait a minute.' })
  const slug = String(getQuery(event).slug ?? '').trim().toLowerCase()
  const message = await slugProblem(slug)
  return { slug, isAvailable: !message, message: message ?? 'Available' }
})
