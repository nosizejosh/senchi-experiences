import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { TERMS_CHANGED } from '../../../../../themes/shared/utils/wording'
import { termsVersionNow } from '../../../utils/bookingWords'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { LAUNCH_TERMS_RULES, launchTermsOf } from '../../../../shared/utils/termsFeesRules'
import { isBookingCode } from '../../../../shared/utils/holds'
import { normaliseGiftCode, SPEND_MESSAGE } from '../../../../shared/utils/codes'
import { checkBookingToken } from '../../../utils/bookingLink'
import { BookingError } from '../../../utils/submitBooking'
import { getCodeSettings } from '../../../utils/codeSettings'
import { payWithGiftCard } from '../../../utils/giftCards'

const body = z.object({
  token: z.string().min(10).max(200),
  payer: z.number().int().min(1).max(200).default(1),
  code: z.string().trim().min(10).max(40),
  /** An agent's booking: the person ticks the terms on the booking page, as for Paystack (D85) */
  acceptTerms: z.literal(true).optional(),
  termsVersion: z.string().max(40).optional()
})

/**
 * POST /api/bookings/:code/gift-card — pays what's due now from a gift card
 * (#62, D170), with the booking's signed token. The amount is the smaller
 * of the card's balance and what the booking owes now, worked out on the
 * server. Tries are limited per address and per booking (the settings), so
 * codes can't be guessed. An agent's booking needs the terms ticked on the
 * booking page first, as for Paystack (D85).
 */
export default defineEventHandler(async (event) => {
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const parsed = body.safeParse(await readBody(event).catch(() => null))
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code) || !parsed.success) throw notFound()
  const g = (await getCodeSettings()).settings.giftCards
  const ip = clientIp(event)
  const tooMany = () => createError({ statusCode: 429, statusMessage: 'Too many tries. Please wait a while and try again.' })
  if (!allowRequest(`gift-try:${ip}`, g.triesPerMinute, 60_000)) throw tooMany()
  const [b] = await getAdminDB().select({ id: booking.id, termsAcceptedAt: booking.termsAcceptedAt }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, parsed.data.token)) throw notFound()
  // Counted only with the booking's own link, so someone who knows a booking code can't use up its guest's tries
  if (!allowRequest(`gift-try-day:${code}`, g.triesPerDayPerBooking, 86_400_000)) throw tooMany()
  const agreeing = !b.termsAcceptedAt
  // The terms' version under today's settings: a number they quote changed since the page opened is new words (#657)
  const termsVersion = agreeing ? await termsVersionNow() : null
  // An assistant's booking (D85) is agreed here, later: the launch terms the person reads now are the ones it keeps (#659)
  const agreedLaunchTerms = agreeing ? launchTermsOf(await rulesNow(LAUNCH_TERMS_RULES)) : null
  if (agreeing) {
    if (!parsed.data.acceptTerms) throw createError({ statusCode: 409, statusMessage: 'Agree to the booking terms to pay.', data: { needsTerms: true } })
    if (parsed.data.termsVersion !== undefined && parsed.data.termsVersion !== termsVersion) throw createError({ statusCode: 409, statusMessage: TERMS_CHANGED, data: { needsTerms: true, termsChanged: true } })
    if (getHeader(event, 'origin') !== geoSite(event).origin || getHeader(event, 'sec-fetch-site') === 'cross-site') {
      throw createError({ statusCode: 403, statusMessage: 'The booking terms are agreed on the booking page.', data: { needsTerms: true } })
    }
  }
  const giftCode = normaliseGiftCode(parsed.data.code)
  if (!giftCode) throw createError({ statusCode: 404, statusMessage: SPEND_MESSAGE.not_found })
  setHeader(event, 'cache-control', 'no-store')
  try {
    const paid = await payWithGiftCard(code, giftCode, { payer: parsed.data.payer })
    // Recorded once the card paid, so a refused try never shows terms agreed
    if (agreeing) {
      const set = await getAdminDB().update(booking).set({ termsAcceptedAt: new Date(), termsVersion, launchTerms: agreedLaunchTerms }).where(and(eq(booking.id, b.id), isNull(booking.termsAcceptedAt))).returning({ id: booking.id })
      if (set.length) await logAuditEvent({ category: 'booking', action: 'booking.terms_accepted', targetType: 'booking', targetId: code, details: JSON.stringify({ via: 'booking page', reference: paid.reference, version: termsVersion }) })
    }
    return paid
  }
  catch (err) {
    if (err instanceof BookingError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
    throw err
  }
})
