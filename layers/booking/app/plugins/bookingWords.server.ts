/**
 * The booking numbers guests read (#657, D270): the hold, the cap per
 * contact, the group size that asks for a quote, how far ahead, and the terms'
 * version, from System → Bookings. Read once per page on the server, so the
 * terms, the Book sheet and the date pickers say them from the first paint
 * and the tick sends the version the server checks. A failure keeps today's
 * defaults (the server still refuses anything outside its rules).
 */
import { DEFAULT_BOOKING_WORDS, type BookingWords } from '../../shared/utils/bookingRules'

export default defineNuxtPlugin(async () => {
  const words = useState<BookingWords>('booking-words', () => ({ ...DEFAULT_BOOKING_WORDS }))
  const now = await $fetch<BookingWords>('/api/booking-rules').catch(() => null)
  if (now && Number.isInteger(now.holdMinutes) && Number.isInteger(now.partnerAnswer?.answerHours) && Array.isArray(now.launchTerms) && typeof now.termsVersion === 'string') words.value = now
})
