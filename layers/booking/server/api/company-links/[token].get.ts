import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { resolveLink } from '../../utils/companyLinks'

/**
 * GET /api/company-links/:token — what a company's booking link is (#585,
 * D256): the company's name and the link's last day, nothing else. Public:
 * the token is the key. 404 for an unknown, ended or expired link, or an
 * inactive company. 30 a minute per address.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`company-link:${clientIp(event)}`, 30, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const c = await resolveLink(String(getRouterParam(event, 'token') ?? ''))
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-robots-tag', 'noindex')
  if (!c) throw createError({ statusCode: 404, statusMessage: 'This company booking link has ended. Ask your company for its new link.' })
  return { company: c.name, expiresOn: c.expiresOn }
})
