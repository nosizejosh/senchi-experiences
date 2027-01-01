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
 * - Offers as they book (#1331): a booking keeps what was said to
 *   OFFERS_AT_BOOKING, with the same version as the sign-up's.
 *
 * A version is its kind, the date its words last changed and the first 8
 * characters of their fingerprint. Change the words of /terms or /privacy,
 * the words around a tick (TermsAgree.vue, InterestSignup.vue) or a sentence
 * below, and tests/unit/themes/wording.test.ts fails until the version here
 * is the one it prints, so new words always get a new version. The words of
 * any version are in this repository's history at the commit that set it.
 * The terms version is sent with the tick and checked by the server, so a
 * page opened before a release can't agree to words it never showed.
 */

/** The sentence beside the terms tick on the Book sheet and the booking page */
export const AGREE_TERMS = 'I agree to the booking terms'

/** The optional offers tick on a "Tell me when" sign-up */
export const OFFERS_CONSENT = 'Also send me occasional offers. (Optional)'

/** The separate, unticked box for offers on the Book sheet (#1331, D542). It names WhatsApp, the one way they go (D511) */
export const OFFERS_AT_BOOKING = 'Also send me occasional offers on WhatsApp. I can stop them at any time. (Optional)'

/** Version of /terms with AGREE_TERMS and the words around the tick on the booking page (TermsAgree.vue) */
export const BOOKING_TERMS_VERSION = 'terms-2026-12-20-4a6668a8'

/** FNV-1a, 8 hex characters: the same on the server and the phone, no crypto needed */
function shortHash(text: string): string {
  let h = 0x811C9DC5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
  return h.toString(16).padStart(8, '0')
}

/**
 * The booking terms' version for the settings /terms quotes (#657, D267,
 * D270): BOOKING_TERMS_VERSION while each says its default, else that
 * version with the values' fingerprint, so a guest's agreement names the
 * numbers they read. At most 34 characters (the routes take 40).
 */
export const termsVersionFor = (quoted: Record<string, number | string>, defaults: Record<string, number | string>): string => versionFor(BOOKING_TERMS_VERSION, quoted, defaults)

/** The same for any page whose words quote settings: the privacy notice's periods too (#664, D282) */
export function versionFor(base: string, quoted: Record<string, number | string>, defaults: Record<string, number | string>): string {
  const keys = Object.keys(quoted).sort()
  if (keys.every(k => quoted[k] === defaults[k])) return base
  return `${base}-${shortHash(keys.map(k => `${k}=${quoted[k]}`).join(';'))}`
}

/** Said when a page sends an older version than the server's (a release came in between, or a setting the terms quote changed) */
export const TERMS_CHANGED = 'The booking terms changed since this page opened. Reload the page, read them and tick the box again.'

/** Version of /privacy with OFFERS_CONSENT, OFFERS_AT_BOOKING and the sign-up form's own words (InterestSignup.vue) */
export const PRIVACY_VERSION = 'privacy-2027-01-01-a147ce38'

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
    : `Message me on WhatsApp, by text or by email when ${t.name} can be booked. I can stop these messages at any time.`
}
