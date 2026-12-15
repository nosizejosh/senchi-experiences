import { createHash } from 'node:crypto'
import { z } from 'zod'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { PLAN_REQUEST_HELP } from '../../../../../catalogue/server/utils/planQuote'
import { v1Booking } from '../../../../../catalogue/shared/utils/apiV1'
import { BookingError, submitBody, submitBooking } from '../../../utils/submitBooking'
import { bookingView } from '../../../utils/bookingView'
import { bookingStatusToken, bookingToken } from '../../../utils/bookingLink'

// Offer codes and link tags are for the guest site; the v1 spec doesn't carry them (#275)
const body = submitBody.omit({ idempotencyKey: true, acceptTerms: true, code: true, attribution: true }).extend({
  /** Which assistant is booking for the person (D85) */
  agent: z.object({ name: z.string().trim().min(2).max(60).regex(/^[\p{L}\p{N} .,'&()+_-]+$/u) })
})

/** An agent's own key, made into the uuid the booking table keys on; namespaced by the agent, so two agents' keys never meet, nor a guest's */
export function agentKey(agent: string, key: string) {
  const h = createHash('sha256').update(`senchi-agent-key:${agent.trim().toLowerCase()}:${key}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h.slice(16, 17), 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/**
 * POST /api/v1/bookings — public once booking opens, the agent path (#119,
 * D34, D85). Header `Idempotency-Key`; body: the quote request plus the
 * person's contact and `agent: { name }`. Submitted like a guest's booking
 * (`submitBooking()`, via 'agent'): priced again on the server, places held
 * for 15 minutes. The terms aren't agreed here: the person agrees on the
 * page in `paymentUrl` before paying. Answers 201 (200 for a retry with the
 * same key) with `v1Booking()`: never the contact back. Until
 * NUXT_PUBLIC_BOOKING_OPEN=true only a signed-in sys-admin may book. 10
 * bookings a minute per address, on top of the API's 120 requests.
 */
export default defineEventHandler(async (event) => {
  const session = await getAuthSession(event).catch(() => null)
  const admin = !!session?.user && isSystemAdmin((session.user as { role?: string }).role)
  if (!useRuntimeConfig().public.bookingOpen && !admin) {
    throw createError({ statusCode: 403, statusMessage: `Booking opens in ${useRuntimeConfig().public.bookingOpensText}.` })
  }
  if (!allowRequest(`agent-booking:${clientIp(event)}`, 10, 60_000)) {
    setResponseHeader(event, 'Retry-After', 60)
    throw createError({ statusCode: 429, statusMessage: 'More than 10 bookings a minute from this address. Wait a minute and try again.' })
  }
  const key = getHeader(event, 'idempotency-key') ?? ''
  if (!/^[A-Za-z0-9_:.-]{8,100}$/.test(key)) throw createError({ statusCode: 400, statusMessage: 'Send an Idempotency-Key header: 8 to 100 letters, digits, - _ : or ., one per booking.' })
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path[0]
    const msg = path === 'contact' ? 'Give the person\'s name and a phone number or email in contact.'
      : path === 'agent' ? 'Say who is booking: agent.name, 2 to 60 characters.'
        : PLAN_REQUEST_HELP
    throw createError({ statusCode: 400, statusMessage: msg })
  }
  const { agent, ...rest } = parsed.data
  try {
    const r = await submitBooking({ ...rest, idempotencyKey: agentKey(agent.name, key) }, { via: 'agent', agent: agent.name })
    const view = (await bookingView(r.bookingId))!
    setHeader(event, 'cache-control', 'no-store')
    setResponseStatus(event, r.created ? 201 : 200)
    return v1Booking(view, { page: bookingToken(r.bookingId, view.date), status: bookingStatusToken(r.bookingId, view.date) }, geoSite(event).origin, { priceChanged: r.priceChanged })
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
})
