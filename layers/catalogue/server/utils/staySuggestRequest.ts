import { z } from 'zod'
import type { H3Event } from 'h3'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { isIsoDate } from '../../shared/utils/quote'
import { aheadWords, BOOKING_RULES, earliestBookable, latestBookable, tooSoonWords } from '../../../booking/shared/utils/bookingRules'
import { COMPANY_TOKEN } from '../../../booking/shared/utils/companyLink'
import { linkPrices, resolveLink } from '../../../booking/server/utils/companyLinks'

const ask = z.object({
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  nights: z.coerce.number().int().min(1).max(14).default(1),
  guests: z.coerce.number().int().min(1).max(200).default(2),
  children: z.coerce.number().int().min(0).max(199).default(0),
  occasion: z.string().regex(/^[a-z0-9-]{2,60}$/).optional(),
  spend: z.enum(['light', 'middle', 'treat']).optional(),
  feel: z.enum(['quiet', 'lively']).optional(),
  /** The stays the guest has, joined by +: in the answer while they fit, however they rank (#867) */
  keep: z.string().max(400).regex(/^[a-z0-9-]+(\+[a-z0-9-]+)*$/).optional()
})
const askForCompany = ask.extend({ company: z.string().regex(COMPANY_TOKEN) })

/**
 * Stays that fit, for both ways of asking (#207, #641): the public GET, and
 * the POST a company's booking link uses, whose token must never be in an
 * address (D256). With a company, its host's stays on its rate card that day
 * are ranked and priced at the card, as the quote prices them (D285).
 */
export async function suggestFor(event: H3Event, input: unknown, withCompany: boolean) {
  if (!allowRequest(`stays:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = (withCompany ? askForCompany : ask).safeParse(input)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a date (YYYY-MM-DD), 1 to 14 nights, 1 to 200 guests, and optionally an occasion, a spend (light, middle, treat) and a feel (quiet, lively).' })
  const { date, nights, guests, children, occasion, spend, feel, keep } = parsed.data
  const today = new Date().toISOString().slice(0, 10)
  const ahead = await rulesNow(BOOKING_RULES)
  if (date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (date < earliestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: tooSoonWords(ahead) }) // #858, D350
  if (date > latestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: `Plans open up to ${aheadWords(ahead.horizonDays)} ahead.` })

  setHeader(event, 'cache-control', 'no-store')
  let agreed: { organizationId: string, prices: Map<string, number> } | undefined
  if ('company' in parsed.data) {
    const company = await resolveLink(parsed.data.company as string)
    if (!company) throw createError({ statusCode: 410, statusMessage: 'This company booking link has ended. Ask your company for its new link.', data: { companyLink: 'ended' } })
    agreed = { organizationId: company.organizationId, prices: await linkPrices(company, date) }
  }
  // The points come from System → Suggestions (#216), cached for a minute
  return await stayOptions({ date, nights, guests, children, occasion, spend, feel, keep }, await getSuggestWeights(), { agreed })
}
