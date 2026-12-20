import { z } from 'zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isIsoDate } from '../../../shared/utils/quote'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { aheadWords, BOOKING_RULES, latestBookable } from '../../../../booking/shared/utils/bookingRules'
/**
 * GET /api/stays/suggest?date=&nights=&guests=&occasion=&spend=&feel= — public
 * (#207, D46). The published stays that can sleep the group on every night,
 * ranked for the occasion and what the guest asked for (spend: light, middle
 * or treat; feel: quiet or lively), with units at one place put together when
 * no single stay sleeps everyone. Each option is priced by the quote engine
 * (D39) for its own share of the group. No net rates, markups, contacts or
 * guest data; nothing is held.
 */
const query = z.object({
  date: z.string().refine(isIsoDate, 'date must be YYYY-MM-DD'),
  nights: z.coerce.number().int().min(1).max(14).default(1),
  guests: z.coerce.number().int().min(1).max(200).default(2),
  occasion: z.string().regex(/^[a-z0-9-]{2,60}$/).optional(),
  spend: z.enum(['light', 'middle', 'treat']).optional(),
  feel: z.enum(['quiet', 'lively']).optional()
})


export default defineEventHandler(async (event) => {
  if (!allowRequest(`stays:${clientIp(event)}`, 60, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a date (YYYY-MM-DD), 1 to 14 nights, 1 to 200 guests, and optionally an occasion, a spend (light, middle, treat) and a feel (quiet, lively).' })
  const { date, nights, guests, occasion, spend, feel } = parsed.data
  const today = new Date().toISOString().slice(0, 10)
  const ahead = await rulesNow(BOOKING_RULES)
  if (date < today) throw createError({ statusCode: 400, statusMessage: 'That date has passed.' })
  if (date > latestBookable(ahead)) throw createError({ statusCode: 400, statusMessage: `Plans open up to ${aheadWords(ahead.horizonDays)} ahead.` })

  // The points come from System → Suggestions (#216), cached for a minute
  const result = await stayOptions({ date, nights, guests, occasion, spend, feel }, await getSuggestWeights())
  setHeader(event, 'cache-control', 'no-store')
  return result
})
