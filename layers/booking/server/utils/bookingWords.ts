import { rulesNow } from '~~/server/utils/ruleSettings'
import { BOOKING_RULES, bookingWords, type BookingWords } from '../../shared/utils/bookingRules'
import { PARTNER_ANSWER_RULES } from '../../shared/utils/partnerAnswerRules'
import { LAUNCH_TERMS_RULES, launchTermsOf } from '../../shared/utils/termsFeesRules'

/**
 * The numbers guests and agents read now (#657, #658): System → Bookings'
 * group, the platform's partner answer window and the launch terms (#659),
 * with the booking terms'
 * version they make. Each is kept 15 seconds per process (D268).
 */
export async function bookingWordsNow(): Promise<BookingWords> {
  const [booking, partner, launch] = await Promise.all([rulesNow(BOOKING_RULES), rulesNow(PARTNER_ANSWER_RULES), rulesNow(LAUNCH_TERMS_RULES)])
  return bookingWords(booking, partner, launchTermsOf(launch))
}

/** The booking terms' version now: what a tick must name */
export const termsVersionNow = async () => (await bookingWordsNow()).termsVersion
