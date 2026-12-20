import { rulesNow } from '~~/server/utils/ruleSettings'
import { BOOKING_RULES, bookingWords } from '../../shared/utils/bookingRules'

/**
 * GET /api/booking-rules — public by design (#657, D270): the numbers from
 * System → Bookings that guests read (the hold, the cap per contact, the
 * group size that asks for a quote, how far ahead) and the booking terms'
 * version they make, so the terms, the Book sheet and the date pickers say
 * what the server does. No other setting, no personal data; a minute's cache.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'cache-control', 'public, max-age=60')
  return bookingWords(await rulesNow(BOOKING_RULES))
})
