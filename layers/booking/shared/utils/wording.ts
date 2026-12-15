/**
 * The words a guest agrees to, and which version of them (#439, D133; TRD
 * Data protection: "Consents are stored with date and wording version").
 *
 * - Booking terms: a booking keeps `terms_version` beside `terms_accepted_at`.
 *   The version covers the booking terms page (/terms) and the tick's
 *   sentence. The one-line terms shown beside the tick come from the
 *   booking's own copy of its policy (`booking.policy`), kept at submit.
 * - "Tell me when" consent: a sign-up keeps the exact sentence ticked
 *   (`consent_wording`, it can differ by occasion) and `consent_version`,
 *   which covers the privacy notice (/privacy) and the offers sentence.
 *
 * Change the words of /terms or /privacy, or a sentence below, and
 * tests/unit/booking/wording.test.ts fails until the matching version here
 * gets a new date (and the test its new fingerprint). The words of any
 * version are in this repository's history at the commit that set it.
 */

/** The sentence beside the terms tick on the Book sheet and the booking page */
export const AGREE_TERMS = 'I agree to the booking terms'

/** The optional offers tick on a "Tell me when" sign-up */
export const OFFERS_CONSENT = 'Also send me occasional offers. (Optional)'

/** Version of /terms with AGREE_TERMS */
export const BOOKING_TERMS_VERSION = 'terms-2026-12-15'

/** Version of /privacy with OFFERS_CONSENT */
export const PRIVACY_VERSION = 'privacy-2026-12-15'

/**
 * The consent sentence a "Tell me when" sign-up shows: an interest-list
 * occasion's own sentence if it has one, otherwise the standard one. The
 * occasion page and POST /api/interest both use this, so what is stored is
 * what was shown.
 */
export function interestConsentSentence(t: { name: string, status: string, content?: Record<string, unknown> | null }): string {
  const own = t.status === 'interest' ? (t.content?.interest as { consentText?: unknown } | undefined)?.consentText : undefined
  return typeof own === 'string' && own.trim()
    ? own
    : `Message me on WhatsApp or by email when ${t.name} can be booked. I can stop these messages at any time.`
}
