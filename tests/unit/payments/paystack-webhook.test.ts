import { describe, it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import {
  verifyPaystackWebhook,
  WebhookSignatureError
} from '../../../layers/payments/server/utils/paystackWebhook'

const SECRET_KEY = 'sk_test_abc123def456'
const SIGNING_SECRET = 'whsec_test_signing_secret'
const BODY = Buffer.from(JSON.stringify({ event: 'charge.success', data: { id: 1 } }))
const NOW_MS = 1700000000000  // fixed reference time

function makeNewSig(body: Buffer, signingSecret: string, tSec: number, keyId = 'k1'): string {
  const payload = Buffer.from(`${tSec}.${body.toString('utf8')}`)
  const hex = createHmac('sha512', signingSecret).update(payload).digest('hex')
  return `t=${tSec},v1=${keyId}:${hex}`
}

function makeLegacySig(body: Buffer, secretKey: string): string {
  return createHmac('sha512', secretKey).update(body).digest('hex')
}

describe('verifyPaystackWebhook', () => {
  describe('new Paystack-Signature format', () => {
    it('accepts a valid signature', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const sig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).not.toThrow()
    })

    it('accepts a signature 299 seconds old', () => {
      const tSec = Math.floor(NOW_MS / 1000) - 299
      const sig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).not.toThrow()
    })

    it('rejects a signature 301 seconds old', () => {
      const tSec = Math.floor(NOW_MS / 1000) - 301
      const sig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('rejects a signature from 301 seconds in the future', () => {
      const tSec = Math.floor(NOW_MS / 1000) + 301
      const sig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('rejects a tampered body', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const sig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      const tamperedBody = Buffer.from(JSON.stringify({ event: 'charge.failed', data: { id: 1 } }))
      expect(() =>
        verifyPaystackWebhook(tamperedBody, { 'paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('rejects a wrong signing secret', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const sig = makeNewSig(BODY, 'whsec_wrong_secret', tSec)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('rejects when signing secret is not configured', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const sig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': sig }, SECRET_KEY, undefined, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('falls back to the legacy signature when both headers arrive but no signing secret is configured', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const headers = {
        'paystack-signature': makeNewSig(BODY, SIGNING_SECRET, tSec),
        'x-paystack-signature': makeLegacySig(BODY, SECRET_KEY)
      }
      expect(() => verifyPaystackWebhook(BODY, headers, SECRET_KEY, undefined, NOW_MS)).not.toThrow()
    })

    it('does not fall back to legacy when a configured signing secret fails', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const headers = {
        'paystack-signature': makeNewSig(BODY, 'whsec_wrong_secret', tSec),
        'x-paystack-signature': makeLegacySig(BODY, SECRET_KEY)
      }
      expect(() => verifyPaystackWebhook(BODY, headers, SECRET_KEY, SIGNING_SECRET, NOW_MS)).toThrow(WebhookSignatureError)
    })

    it('rejects a malformed header (no t= field)', () => {
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': 'v1=k1:abc123' }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('rejects a malformed v1 value (no colon)', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'paystack-signature': `t=${tSec},v1=nocolon` }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })
  })

  describe('legacy X-Paystack-Signature fallback', () => {
    it('accepts a valid legacy signature', () => {
      const sig = makeLegacySig(BODY, SECRET_KEY)
      expect(() =>
        verifyPaystackWebhook(BODY, { 'x-paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).not.toThrow()
    })

    it('rejects an invalid legacy signature', () => {
      expect(() =>
        verifyPaystackWebhook(BODY, { 'x-paystack-signature': 'bad' }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('rejects a tampered body with legacy signature', () => {
      const sig = makeLegacySig(BODY, SECRET_KEY)
      const tampered = Buffer.from('{"event":"charge.failed"}')
      expect(() =>
        verifyPaystackWebhook(tampered, { 'x-paystack-signature': sig }, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })

    it('prefers new format over legacy when both headers are present', () => {
      const tSec = Math.floor(NOW_MS / 1000)
      const validNewSig = makeNewSig(BODY, SIGNING_SECRET, tSec)
      const invalidLegacySig = 'badbadbadbad'
      // Should succeed because new sig is valid, legacy is ignored
      expect(() =>
        verifyPaystackWebhook(
          BODY,
          { 'paystack-signature': validNewSig, 'x-paystack-signature': invalidLegacySig },
          SECRET_KEY,
          SIGNING_SECRET,
          NOW_MS
        )
      ).not.toThrow()
    })
  })

  describe('missing headers', () => {
    it('rejects when no signature header is present', () => {
      expect(() =>
        verifyPaystackWebhook(BODY, {}, SECRET_KEY, SIGNING_SECRET, NOW_MS)
      ).toThrow(WebhookSignatureError)
    })
  })
})
