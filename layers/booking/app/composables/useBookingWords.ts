import { DEFAULT_BOOKING_WORDS, type BookingWords } from '../../shared/utils/bookingRules'

/** The booking numbers guests read, from System → Bookings (#657, D270; read on the server by plugins/bookingWords.server.ts) */
export const useBookingWords = () => useState<BookingWords>('booking-words', () => ({ ...DEFAULT_BOOKING_WORDS }))
