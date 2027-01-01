import { z } from '../../../../shared/app/utils/zod'
import { clientIp } from '~~/server/utils/rateLimit'
import { conciergeTurn } from '../../utils/conciergeService'

const slug = z.string().regex(/^[a-z0-9-]{2,80}$/)
const body = z.object({
  theme: z.string().regex(/^[a-z0-9-]{2,60}$/),
  /** A random id this browser keeps, only to count 5 conversations a day (D237); stored hashed */
  device: z.string().regex(/^[A-Za-z0-9-]{16,64}$/),
  conversation: z.object({ id: z.string().uuid(), token: z.string().min(20).max(64) }).optional(),
  // System → Concierge's length is applied by the turn (#665); this is its highest bound
  message: z.string().trim().min(1).max(2000),
  plan: z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    guests: z.number().int().min(1).max(200),
    nights: z.number().int().min(1).max(14).optional(),
    stops: z.array(z.object({ product: slug, day: z.number().int().min(0).max(14).optional() })).max(12)
  })
})

/**
 * POST /api/concierge/chat — public by design (#61, D248 to D252): one guest
 * message from the planner's talk bar. Off (the switch or the key) answers
 * `{ ended: 'off' }` and the planner replies as it always has. The words are
 * sent to the model without phone numbers, emails, codes or names (D239, #1201); every
 * amount in the answer comes from the quote engine through the tools (D249);
 * nothing is held or paid here. 10 messages a minute per address (fixed);
 * new conversations a day per address and per browser, messages a
 * conversation (30, 5 and 20 by default: System → Concierge, #665, D277), and
 * the month's cap (D251).
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'no-store')
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Send the occasion, this browser\'s id, the message and the plan on screen.' })
  const origin = String(useRuntimeConfig().public.baseURL || getRequestURL(event).origin).replace(/\/$/, '')
  return conciergeTurn(parsed.data, clientIp(event), origin)
})
