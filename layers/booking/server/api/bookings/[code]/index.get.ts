import { eq } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowRequest, clientIp } from '~~/server/utils/rateLimit'
import { isBookingCode } from '../../../../shared/utils/holds'
import { changeOffers } from '../../../utils/weatherChanges'
import { bookingView } from '../../../utils/bookingView'
import { checkBookingToken } from '../../../utils/bookingLink'
import { aroundOnBooking } from '../../../../../around/server/utils/aroundData'
import { queueVerify } from '../../../utils/paymentJobs'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { KEEP_RULES } from '../../../../../themes/shared/utils/keepOnPhone'
import { REMINDER_RULES } from '../../../../shared/utils/reminderRules'

/**
 * GET /api/bookings/:code?token=… — public with the booking's signed token
 * (TRD T4). The booking page polls this after checkout: it reads the status
 * the server set and never changes it. A wrong code or token both answer
 * 404, so neither can be guessed one at a time. Rate-limited per address.
 * With `check=1` (the page after Paystack sends the guest back, #36) it
 * also asks the server to verify the latest open payment with Paystack,
 * at most every 20 seconds a booking, in case the webhook is slow; only
 * the server's own check can mark anything paid (TRD Payments step 2).
 */
export default defineEventHandler(async (event) => {
  if (!allowRequest(`booking-read:${clientIp(event)}`, 120, 60_000)) {
    throw createError({ statusCode: 429, statusMessage: 'Too many requests. Please try again in a minute.' })
  }
  const code = String(getRouterParam(event, 'code') ?? '').toUpperCase()
  const token = getQuery(event).token as string | undefined
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Booking not found' })
  if (!isBookingCode(code)) throw notFound()
  const [b] = await getAdminDB().select({ id: booking.id }).from(booking).where(eq(booking.code, code)).limit(1)
  if (!b || !checkBookingToken(b.id, token)) throw notFound()
  setHeader(event, 'cache-control', 'no-store')
  const view = await bookingView(b.id)
  if (getQuery(event).check === '1') {
    const open = view?.payments.findLast(p => p.status === 'initialized')
    if (open) await queueVerify(open.reference)
  }
  if (!view) return view
  // Weather changes (#590, D261): the priced choices for each stop that can still change, worked out here so the page
  // draws them with the rest of the card (fetched after it drew, they pushed the day down: Lighthouse's layout shift, D52)
  const weatherOffers: Record<string, { why: string | null, shares: string | null, nextDay: unknown, nextDayWhy: string | null, nextDayWaits: boolean, swaps: unknown[] }> = {}
  for (const l of view.lines) {
    // Not tied to D181's askable: after a same-day move was declined, or on a stop the host runs, the next day or a swap may still help
    if (!l.weather?.over || l.weatherKept || l.date <= new Date().toISOString().slice(0, 10) || (l.move && l.move.answer !== 'no') || view.weatherChanges.some(c => c.product === l.product && c.day === l.day && ['asked', 'held', 'applied'].includes(c.status))) continue
    try {
      const o = await changeOffers(b.id, { product: l.product, day: l.day })
      weatherOffers[`${l.product}-${l.day}`] = { why: o.why, shares: o.shares, nextDay: o.nextDay, nextDayWhy: o.nextDayWhy, nextDayWaits: o.nextDayWaits, swaps: o.swaps }
    }
    catch {
      // A stop that can't be priced just offers nothing more; the forecast and same-day moves still show
    }
  }
  // Remind me on this phone says when reminders go: System → Reminders' days (#660, D274)
  const [reminders, keep] = await Promise.all([rulesNow(REMINDER_RULES), rulesNow(KEEP_RULES)])
  // People around (#935, D387): nothing at all unless it's on and this trip can have it
  return { ...view, around: await aroundOnBooking(b.id), weatherOffers, reminderDays: reminders.pushDaysAhead, /** When the app is offered (#980) */ keep }
})
