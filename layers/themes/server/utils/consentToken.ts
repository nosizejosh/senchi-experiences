import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Proof that this site showed a "Tell me when" sentence (#493, D174). The
 * occasion's page gets a signature over its slug and the exact sentence; a
 * sign-up sent later (kept on the phone with no signal, D150, or from a page
 * left open) whose words have since been changed in System → Themes is still
 * kept, with the words it showed, when it brings a valid signature. Words the
 * site never showed have none, so they are still refused (D133).
 *
 * The privacy notice's version the page was built with (D133, `privacyVersion()`)
 * is signed too, and stored with the sign-up, so a release in between can't
 * file old words under a new version.
 *
 * Signed with a key derived from the Better-Auth secret, so nothing is stored
 * and nothing new is configured.
 * Format: `<issued seconds, base36>.<privacy version>.<signature>`.
 */
/** A page's signature lasts 8 days: a page the app keeps (7 days) plus the day a sign-up may wait on the phone */
export const CONSENT_TOKEN_DAYS = 8

function key(): Buffer | null {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  return secret ? createHmac('sha256', secret).update('senchi-consent-wording-v1').digest() : null
}

// Slugs, base36 times and versions hold no ':', so the fields can't run into each other
const sign = (k: Buffer, slug: string, sentence: string, iat: string, version: string) =>
  createHmac('sha256', k).update(`consent:${slug}:${iat}:${version}:${sentence.trim()}`).digest('base64url').slice(0, 32)

// The second fingerprint is the periods the notice quoted, when they weren't the defaults (#664)
const VERSION = /^[a-z]+-\d{4}-\d{2}-\d{2}-[0-9a-f]{8}(-[0-9a-f]{8})?$/

/** The page's signature for `sentence` on the occasion `slug` under privacy `version`; null when the server has no secret */
export function consentToken(slug: string, sentence: string, version: string, now = Date.now()): string | null {
  const k = key()
  if (!k || !VERSION.test(version)) return null
  const iat = Math.floor(now / 1000).toString(36)
  return `${iat}.${version}.${sign(k, slug, sentence, iat, version)}`
}

/**
 * The privacy version a valid signature carries, when `token` is this site's
 * signature over `sentence` for `slug`, made in the last 8 days; otherwise null
 */
export function checkConsentToken(slug: string, sentence: string, token: string | undefined | null, now = Date.now()): string | null {
  const k = key()
  if (!k || !token || token.length > 100) return null
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [iat, version, sig] = parts as [string, string, string]
  if (!/^[0-9a-z]{1,10}$/.test(iat) || !VERSION.test(version)) return null
  const at = parseInt(iat, 36) * 1000
  if (at > now + 5 * 60_000 || at < now - CONSENT_TOKEN_DAYS * 86_400_000) return null
  const want = Buffer.from(sign(k, slug, sentence, iat, version))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got) ? version : null
}
