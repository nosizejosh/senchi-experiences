import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest } from '~~/server/utils/rateLimit'
import { PLAN_REQUEST_HELP, planDay, planRequest } from '../../../catalogue/server/utils/planQuote'
import { v1Booking, v1Quote } from '../../../catalogue/shared/utils/apiV1'
import { guestTaxes } from '../../../catalogue/shared/utils/tax'
import { isBookingCode } from '../../shared/utils/holds'
import { BookingError, submitBody, submitBooking } from './submitBooking'
import { bookingView } from './bookingView'
import { bookingStatusToken, bookingToken, checkBookingStatusToken } from './bookingLink'
import { linkKeep } from './retentionPeriods'

/**
 * The agent path (#119, D34, D85): a quote, a booking that holds for 15
 * minutes, and its status. Shared by the /api/v1 routes and the MCP server's
 * tools (#120, D152), so an assistant gets the same rules, limits and errors
 * whichever door it uses. Each throws what the API answers: 400 with a
 * sentence saying what to send, 403, 404, 409 (with `data`) or 429.
 */

/** Offer codes are for the guest site; the v1 spec doesn't carry them (#275) */
const quoteBody = planRequest.omit({ code: true, company: true })

/**
 * Flights are for the guest site too (#540, D262): an assistant's stop is
 * priced and booked without arrivals, so a pick-up is one car count for the
 * whole group as before, and no flight reaches the public API's bookings.
 */
const noArrivals = <T extends { stops?: Array<string | { product: string, arrivals?: unknown, trip?: unknown }> }>(body: T): T =>
  body.stops ? { ...body, stops: body.stops.map(s => typeof s === 'string' ? s : (({ arrivals: _a, trip: _t, ...rest }) => rest)(s)) } : body

// Offer codes and link tags are for the guest site; the v1 spec doesn't carry them (#275)
// A company's booking link (#585, D256) is for its people on the guest site, not for agents
// Wishes (#865, D354) are the planner's: the v1 spec doesn't carry them either
const bookBody = submitBody.omit({ idempotencyKey: true, acceptTerms: true, code: true, attribution: true, company: true, wishes: true }).extend({
  /** Which assistant is booking for the person (D85) */
  agent: z.object({ name: z.string().trim().min(2).max(60).regex(/^[\p{L}\p{N} .,'&()+_-]+$/u) })
})

/** An Idempotency-Key as v1 takes it: 8 to 100 letters, digits, - _ : or . */
export const AGENT_KEY = /^[A-Za-z0-9_:.-]{8,100}$/

/** A limit reached: the routes add `Retry-After: 60` to every 429 */
const tooMany = (message: string) => createError({ statusCode: 429, statusMessage: message })

/** An agent's own key, made into the uuid the booking table keys on; namespaced by the agent, so two agents' keys never meet, nor a guest's */
export function agentKey(agent: string, key: string) {
  const h = createHash('sha256').update(`senchi-agent-key:${agent.trim().toLowerCase()}:${key}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h.slice(16, 17), 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/**
 * A day priced like the planner (`planDay()`, D39): the request says which
 * occasion, when, how many and which stops; every amount comes from the
 * database. Nothing is held. 60 a minute per address.
 */
export async function agentQuote(raw: unknown, ip: string, origin: string) {
  if (!allowRequest(`quote:${ip}`, 60, 60_000)) throw tooMany('Too many quotes from this address. Wait a minute and try again.')
  const parsed = quoteBody.safeParse(raw)
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: PLAN_REQUEST_HELP })
  const { theme, policy, quote, products, taxes, taxSettings, hostPrices, quoteAboveGuests } = await planDay(noArrivals(parsed.data))
  return v1Quote({
    theme: theme.slug,
    quote,
    policy,
    ownTerms: quote.lines.flatMap(l => products.get(l.product)?.ownTerms ? [{ product: l.product, refundTiers: products.get(l.product)!.ownTerms! }] : []),
    needsQuote: hostPrices,
    quoteAboveGuests,
    taxes: guestTaxes(taxes, taxSettings.show)
  }, origin)
}

/**
 * Books for a person (`submitBooking()`, via 'agent'): priced again on the
 * server, places held for the hold time (System → Bookings), the terms left for the person to agree
 * on the page in `paymentUrl`. Booking open (or `admin`, a signed-in
 * sys-admin) first, then 10 a minute per address. `created` is false for a
 * retry with the same key from the same agent. `keyName` names the key in
 * the refusal (the MCP tool's argument; v1's header by default). Never the
 * contact back.
 */
export async function agentBook(input: { raw: unknown, key: string, ip: string, admin: boolean, keyName?: string }, origin: string) {
  const config = useRuntimeConfig()
  if (!config.public.bookingOpen && !input.admin) {
    throw createError({ statusCode: 403, statusMessage: `Booking opens in ${config.public.bookingOpensText}.` })
  }
  if (!allowRequest(`agent-booking:${input.ip}`, 10, 60_000)) throw tooMany('More than 10 bookings a minute from this address. Wait a minute and try again.')
  // The key is a header on /api/v1 and an argument over MCP: the sentence names the one the caller can send
  if (!AGENT_KEY.test(input.key)) throw createError({ statusCode: 400, statusMessage: `Send ${input.keyName ?? 'an Idempotency-Key header'}: 8 to 100 letters, digits, - _ : or ., one per booking.` })
  const parsed = bookBody.safeParse(input.raw)
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path[0]
    const msg = path === 'contact' ? 'Give the person\'s name and a phone number or email in contact.'
      : path === 'agent' ? 'Say who is booking: agent.name, 2 to 60 characters.'
        : PLAN_REQUEST_HELP
    throw createError({ statusCode: 400, statusMessage: msg })
  }
  const { agent, ...rest } = noArrivals(parsed.data)
  try {
    const r = await submitBooking({ ...rest, idempotencyKey: agentKey(agent.name, input.key) }, { via: 'agent', agent: agent.name })
    const view = (await bookingView(r.bookingId))!
    return {
      created: r.created,
      booking: v1Booking(view, { page: bookingToken(r.bookingId, view.date, await linkKeep()), status: bookingStatusToken(r.bookingId, view.date, await linkKeep()) }, origin, { priceChanged: r.priceChanged })
    }
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
    throw err
  }
}

/**
 * A booking's status with its status-only token. The booking page's own
 * token doesn't work here, nor this one there; a wrong code or token both
 * answer 404. Never the contact details.
 */
export async function agentBookingStatus(rawCode: unknown, rawToken: unknown, origin: string) {
  const code = String(rawCode ?? '').toUpperCase()
  const token = String(rawToken ?? '')
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingStatusToken(b.id, token)) throw notFound()
  const view = (await bookingView(b.id))!
  return v1Booking(view, { status: token }, origin)
}
