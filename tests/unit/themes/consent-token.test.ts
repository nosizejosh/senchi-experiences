import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkConsentToken, consentToken } from '../../../layers/themes/server/utils/consentToken'

/**
 * A sign-up kept on the phone is still kept when the occasion's words change
 * before it is sent (#493, D174), but only with words this site showed, and
 * under the privacy version the page was built with.
 */
const OLD = 'Email or WhatsApp me when Wellness reset weekends open. I can stop these messages at any time.'
const V = 'privacy-2026-12-16-c1760601'
const now = Date.UTC(2026, 11, 16, 9)

beforeEach(() => vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'unit-test-secret-0123456789' })))
afterEach(() => vi.unstubAllGlobals())

describe('the page\'s signature over its sign-up sentence (#493)', () => {
  it('proves the sentence, the occasion and the privacy version, and gives the version back', () => {
    const tok = consentToken('wellness-reset', OLD, V, now)!
    expect(tok).toMatch(/^[0-9a-z]+\.privacy-2026-12-16-c1760601\.[A-Za-z0-9_-]{32}$/)
    expect(checkConsentToken('wellness-reset', OLD, tok, now + 3 * 3600_000)).toBe(V)
    expect(checkConsentToken('wellness-reset', `  ${OLD}\n`, tok, now)).toBe(V)
    expect(checkConsentToken('wellness-reset', OLD.replace('at any time', 'never'), tok, now)).toBeNull()
    expect(checkConsentToken('honeymoon', OLD, tok, now)).toBeNull()
    // Another version written into the token breaks its signature
    expect(checkConsentToken('wellness-reset', OLD, tok.replace(V, 'privacy-2027-01-01-00000000'), now)).toBeNull()
  })
  it('takes the longest version there is: periods changed, and a map company named (D468)', () => {
    const long = `${V}-0123abcd-geoapify`
    expect(checkConsentToken('wellness-reset', OLD, consentToken('wellness-reset', OLD, long, now), now)).toBe(long)
    expect(consentToken('wellness-reset', OLD, `${V}-nobody`, now)).toBeNull()
  })
  it('lasts 8 days, and none comes from the future', () => {
    const tok = consentToken('wellness-reset', OLD, V, now)!
    expect(checkConsentToken('wellness-reset', OLD, tok, now + 7.9 * 86_400_000)).toBe(V)
    expect(checkConsentToken('wellness-reset', OLD, tok, now + 8.1 * 86_400_000)).toBeNull()
    expect(checkConsentToken('wellness-reset', OLD, consentToken('wellness-reset', OLD, V, now + 3600_000)!, now)).toBeNull()
  })
  it('refuses a missing, garbled, padded or other-key signature', () => {
    const tok = consentToken('wellness-reset', OLD, V, now)!
    for (const bad of [undefined, null, '', 'x', 'a.b', `${tok}x`, `${tok}.x`, tok.replace(/.$/, c => (c === 'A' ? 'B' : 'A')), `zz.${V}.${'a'.repeat(32)}`, 'z'.repeat(101)]) {
      expect(checkConsentToken('wellness-reset', OLD, bad, now)).toBeNull()
    }
    vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'another-secret-9876543210' }))
    expect(checkConsentToken('wellness-reset', OLD, tok, now)).toBeNull()
  })
  it('signs nothing without a secret or with a malformed version', () => {
    expect(consentToken('wellness-reset', OLD, 'v1', now)).toBeNull()
    vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: '' }))
    const saved = process.env.NUXT_BETTER_AUTH_SECRET
    delete process.env.NUXT_BETTER_AUTH_SECRET
    expect(consentToken('wellness-reset', OLD, V, now)).toBeNull()
    if (saved !== undefined) process.env.NUXT_BETTER_AUTH_SECRET = saved
  })
})
