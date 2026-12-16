import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Proof that this site showed a "Tell me when" sentence (#493, D174). The
 * occasion's page gets a signature over its slug and the exact sentence; a
 * sign-up sent later (kept on the phone with no signal, D150, or from a page
 * left open) whose words have since been changed in System → Themes is still
 * kept, with the words it showed, when it brings a valid signature. Words the
 * site never showed have none, so they are still refused (D133).
 *
 * Signed with a key derived from the Better-Auth secret, so nothing is stored
 * and nothing new is configured. Format: `<issued seconds, base36>.<signature>`.
 */
/** A page's signature lasts 14 days: a page kept by the app plus the day a sign-up may wait on the phone */
export const CONSENT_TOKEN_DAYS = 14

function key(): Buffer | null {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  return secret ? createHmac('sha256', secret).update('senchi-consent-wording-v1').digest() : null
}

const sign = (k: Buffer, slug: string, sentence: string, iat: string) =>
  createHmac('sha256', k).update(`consent:${slug}:${iat}:${sentence.trim()}`).digest('base64url').slice(0, 32)

/** The page's signature for `sentence` on the occasion `slug`; null when the server has no secret */
export function consentToken(slug: string, sentence: string, now = Date.now()): string | null {
  const k = key()
  if (!k) return null
  const iat = Math.floor(now / 1000).toString(36)
  return `${iat}.${sign(k, slug, sentence, iat)}`
}

/** True when `token` is this site's signature over `sentence` for `slug`, made in the last 14 days */
export function checkConsentToken(slug: string, sentence: string, token: string | undefined | null, now = Date.now()): boolean {
  const k = key()
  if (!k || !token || token.length > 60) return false
  const [iat, sig] = token.split('.')
  if (!iat || !sig || !/^[0-9a-z]{1,10}$/.test(iat)) return false
  const at = parseInt(iat, 36) * 1000
  if (at > now + 5 * 60_000 || at < now - CONSENT_TOKEN_DAYS * 86_400_000) return false
  const want = Buffer.from(sign(k, slug, sentence, iat))
  const got = Buffer.from(sig)
  return want.length === got.length && timingSafeEqual(want, got)
}
