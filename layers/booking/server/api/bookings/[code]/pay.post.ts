import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { checkBookingToken } from '../../../utils/bookingLink'
import { BookingError } from '../../../utils/submitBooking'
import { startCheckout } from '../../../utils/startCheckout'
import { isSafeReturn } from '../../../../shared/utils/payments'
import { TERMS_CHANGED } from '../../../../../themes/shared/utils/wording'
import { termsVersionNow } from '../../../utils/bookingWords'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { LAUNCH_TERMS_RULES, launchTermsOf } from '../../../../shared/utils/termsFeesRules'
import { paystackError } from '../../../../../payments/server/utils/paystackError'

const body = z.object({
  token: z.string().min(10).max(200),
  /** Which payer (1 = the organiser; others come with split payment, #98) */
  payer: z.number().int().min(1).max(200).default(1),
  /** A path on this site to come back to after paying */
  returnTo: z.string().max(300).optional(),
  /** The person agreed to the booking terms on this page: needed once for a booking an agent made (D85) */
  acceptTerms: z.literal(true).optional(),
  /** The version of the terms the page showed with the tick (#439, D133) */
  termsVersion: z.string().max(40).optional()
})

/**
 * POST /api/bookings/:code/pay — public with the booking's signed token
 * (TRD T4), guest checkout (#36). Replaces D23's admin-only initialize for
 * guests: the amount comes from the booking (deposit, or full, then the
 * balance), never from the request. Answers { reference, authorizationUrl,
 * amountPesewas, purpose, reused }; the guest goes to Paystack's page. A
 * second tap within 30 minutes gets the same checkout. 409 when the hold
 * ran out or there is nothing to pay. Wrong code or token: 404. A booking an
 * agent made needs `acceptTerms: true` once, ticked by the person on the
 * page (409 with `needsTerms` until then, D85).
 * Rate-limited per address. Nothing here marks anything paid.
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-pay:${clientIp(event)}`, 20, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code) || !parsed.success) throw notFound()
  const db = getAdminDB()
  const [b] = await db.select({ id: booking.id, onDate: booking.onDate, termsAcceptedAt: booking.termsAcceptedAt }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  // A booking an agent made: the person agrees to the terms here, on this site's page, before their first payment (D85).
  // A browser can't fake its Origin, so a tick sent from anywhere else (an agent's server, another site) is refused
  const agreeing = !b.termsAcceptedAt
  // The terms' version under today's settings: a number they quote changed since the page opened is new words (#657)
  const termsVersion = agreeing ? await termsVersionNow() : null
  // An assistant's booking (D85) is agreed here, later: the launch terms the person reads now are the ones it keeps (#659)
  const agreedLaunchTerms = agreeing ? launchTermsOf(await rulesNow(LAUNCH_TERMS_RULES)) : null
  if (agreeing) {
    if (!parsed.data.acceptTerms) throw createError({ statusCode: 409, statusMessage: 'Agree to the booking terms to pay.', data: { needsTerms: true } })
    if (parsed.data.termsVersion !== undefined && parsed.data.termsVersion !== termsVersion) throw createError({ statusCode: 409, statusMessage: TERMS_CHANGED, data: { needsTerms: true, termsChanged: true } })
    const site = geoSite(event).origin
    if (getHeader(event, 'origin') !== site || getHeader(event, 'sec-fetch-site') === 'cross-site') {
      throw createError({ statusCode: 403, statusMessage: 'The booking terms are agreed on the booking page.', data: { needsTerms: true } })
    }
  }

  const returnTo = parsed.data.returnTo && isSafeReturn(parsed.data.returnTo)
    ? parsed.data.returnTo
    : `/booking/${code}?token=${encodeURIComponent(parsed.data.token)}`
  const base = String(useRuntimeConfig().public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  try {
    setHeader(event, 'cache-control', 'no-store')
    const checkout = await startCheckout(code, { payer: parsed.data.payer, callbackUrl: `${base}${returnTo}` })
    // Recorded once the checkout opened, so an ended booking never shows terms agreed
    if (agreeing) {
      const set = await db.update(booking).set({ termsAcceptedAt: new Date(), termsVersion, launchTerms: agreedLaunchTerms }).where(and(eq(booking.id, b.id), isNull(booking.termsAcceptedAt))).returning({ id: booking.id })
      if (set.length) await logAuditEvent({ category: 'booking', action: 'booking.terms_accepted', targetType: 'booking', targetId: code, details: JSON.stringify({ via: 'booking page', reference: checkout.reference, version: termsVersion }) })
    }
    return checkout
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    return paystackError(err)
  }
})
