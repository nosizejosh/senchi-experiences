import { rulesNow } from '~~/server/utils/ruleSettings'
import { BOOKING_RULES, bookingWords, type BookingWords } from '../../shared/utils/bookingRules'
import { PARTNER_ANSWER_RULES } from '../../shared/utils/partnerAnswerRules'

/**
 * The numbers guests and agents read now (#657, #658): System → Bookings'
 * group and the platform's partner answer window, with the booking terms'
 * version they make. Each is kept 15 seconds per process (D268).
 */
export async function bookingWordsNow(): Promise<BookingWords> {
  const [booking, partner] = await Promise.all([rulesNow(BOOKING_RULES), rulesNow(PARTNER_ANSWER_RULES)])
  return bookingWords(booking, partner)
}

/** The booking terms' version now: what a tick must name */
export const termsVersionNow = async () => (await bookingWordsNow()).termsVersion
