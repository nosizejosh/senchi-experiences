import { v7 as uuidv7 } from 'uuid'
import { z } from '../../../../shared/app/utils/zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { consentTime } from '../../../../themes/server/utils/consentTime'
import { isEmail, normalisePhone } from '../../../../themes/shared/utils/contact'
import { askToBeTold } from '../../utils/guideWaits'

/**
 * POST /api/guide/tell — public (#1128, D516): tell me when this place can be
 * booked. A number or an email, never both, with the tick and the sentence it
 * was beside (R35). The answer is the same for somebody we have already, and a
 * contact is never logged or said back. Kept on the phone with no signal, it
 * comes up to a day later with the time they agreed (D150).
 */
const body = z.object({
  page: z.string().regex(/^[a-z0-9-]{1,80}$/),
  phone: z.string().trim().max(30).optional().default(''),
  email: z.string().trim().max(254).optional().default(''),
  consent: z.literal(true),
  wording: z.string().trim().min(1).max(300),
  wordingToken: z.string().max(100).optional(),
  agreedAt: z.string().datetime().optional(),
  /** What the first answer gave, when they change the number they just typed */
  instead: z.uuid().optional(),
  /** Honeypot: people never fill it in */
  website: z.string().max(200).optional().default('')
}).strict()
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  if (!allowRequest(`guide-tell:${clientIp(event)}`, 10, 10 * 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many from here. Try again in a few minutes.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Give a number or an email, and tick the box.' })
  const b = parsed.data
  if (!b.phone === !b.email) throw createError({ statusCode: 400, statusMessage: 'Give a number or an email.' })
  const phone = b.phone ? normalisePhone(b.phone) : null
  if (b.phone && !phone) throw createError({ statusCode: 400, statusMessage: 'That number doesn\'t look right. Write it like 024 123 4567.' })
  if (b.email && !isEmail(b.email)) throw createError({ statusCode: 400, statusMessage: 'That email doesn\'t look right.' })
  if (b.website) return { ok: true, ask: uuidv7() }
  const at = consentTime(b.agreedAt)
  try {
    return { ok: true, ask: await askToBeTold({ page: b.page, phone, email: b.email || null, wording: b.wording, token: b.wordingToken, at, instead: b.instead }) }
  }
  catch (e) {
    // One a phone kept is lost when it is refused (D174): the place and the answer are said, never who
    if (at.getTime() < Date.now() - 5 * 60_000) console.warn(`[guide] a sign-up kept on a phone was refused: ${(e as { statusCode?: number }).statusCode} ${b.page}`)
    throw e
  }
})
