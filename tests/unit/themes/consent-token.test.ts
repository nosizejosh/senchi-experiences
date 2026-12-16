import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkConsentToken, consentToken } from '../../../layers/themes/server/utils/consentToken'

/**
 * A sign-up kept on the phone is still kept when the occasion's words change
 * before it is sent (#493, D174), but only with words this site showed.
 */
const OLD = 'Email or WhatsApp me when Wellness reset weekends open. I can stop these messages at any time.'
const now = Date.UTC(2026, 11, 16, 9)

beforeEach(() => vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'unit-test-secret-0123456789' })))
afterEach(() => vi.unstubAllGlobals())

describe('the page\'s signature over its sign-up sentence (#493)', () => {
  it('proves the sentence and the occasion it was shown on', () => {
    const tok = consentToken('wellness-reset', OLD, now)!
    expect(tok).toMatch(/^[0-9a-z]+\.[A-Za-z0-9_-]{32}$/)
    expect(checkConsentToken('wellness-reset', OLD, tok, now + 3 * 3600_000)).toBe(true)
    expect(checkConsentToken('wellness-reset', `  ${OLD}\n`, tok, now)).toBe(true)
    expect(checkConsentToken('wellness-reset', OLD.replace('at any time', 'never'), tok, now)).toBe(false)
    expect(checkConsentToken('honeymoon', OLD, tok, now)).toBe(false)
  })
  it('lasts 14 days, and none comes from the future', () => {
    const tok = consentToken('wellness-reset', OLD, now)!
    expect(checkConsentToken('wellness-reset', OLD, tok, now + 13.9 * 86_400_000)).toBe(true)
    expect(checkConsentToken('wellness-reset', OLD, tok, now + 14.1 * 86_400_000)).toBe(false)
    expect(checkConsentToken('wellness-reset', OLD, consentToken('wellness-reset', OLD, now + 3600_000)!, now)).toBe(false)
  })
  it('refuses a missing, garbled or other-key signature', () => {
    const tok = consentToken('wellness-reset', OLD, now)!
    for (const bad of [undefined, null, '', 'x', `${tok}x`, tok.replace(/.$/, c => (c === 'A' ? 'B' : 'A')), 'zz.' + 'a'.repeat(60)]) {
      expect(checkConsentToken('wellness-reset', OLD, bad, now)).toBe(false)
    }
    vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: 'another-secret-9876543210' }))
    expect(checkConsentToken('wellness-reset', OLD, tok, now)).toBe(false)
  })
  it('signs nothing without a secret', () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ betterAuthSecret: '' }))
    const saved = process.env.NUXT_BETTER_AUTH_SECRET
    delete process.env.NUXT_BETTER_AUTH_SECRET
    expect(consentToken('wellness-reset', OLD, now)).toBeNull()
    expect(checkConsentToken('wellness-reset', OLD, 'a.b', now)).toBe(false)
    if (saved !== undefined) process.env.NUXT_BETTER_AUTH_SECRET = saved
  })
})
