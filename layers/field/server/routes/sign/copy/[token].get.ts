import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { agreementOf } from '../../../utils/agreement'
import { partnerCopy } from '../../../utils/agreementOffice'

/** GET /sign/copy/:token — the partner's PDF of what both signed (#1105, D506). The link is only ever texted to the number they signed with; it opens nothing else. 20 a minute per address */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`agreement-copy:${clientIp(event)}`, 20, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  const id = agreementOf(String(getRouterParam(event, 'token') ?? ''), 'copy')
  const pdf = id ? await partnerCopy(id) : null
  if (!pdf) throw createError({ statusCode: 404, statusMessage: 'This link doesn\'t open anything.' })
  setHeader(event, 'cache-control', 'private, no-store')
  setHeader(event, 'x-robots-tag', 'noindex, nofollow')
  setHeader(event, 'content-type', 'application/pdf')
  setHeader(event, 'content-disposition', 'inline; filename="Partner agreement.pdf"')
  return pdf
})
