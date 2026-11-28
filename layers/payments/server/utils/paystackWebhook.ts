/**
 * Paystack webhook signature verification — dual-format.
 *
 * New format  (Paystack-Signature header):
 *   t=<unix_seconds>,v1=<key_id>:<hmac_sha512_hex>
 *   Payload to sign: "<t>.<rawBody>"  (keyed with the whsec_ signing secret)
 *   Reject if |now − t| > 300 seconds.
 *
 * Legacy fallback  (X-Paystack-Signature header):
 *   HMAC-SHA512 of raw body keyed with the secret key.
 */

import { createHmac, timingSafeEqual } from 'node:crypto'

export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WebhookSignatureError'
  }
}

/**
 * Verify a Paystack webhook request.
 *
 * @param rawBody        Raw request body bytes.
 * @param headers        Request headers (keys case-insensitive).
 * @param secretKey      NUXT_PAYSTACK_SECRET_KEY — used for legacy X-Paystack-Signature.
 * @param signingSecret  NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET — used for new Paystack-Signature.
 * @param nowMs          Current time in ms (injectable for tests; defaults to Date.now()).
 * @throws WebhookSignatureError on any verification failure.
 */
export function verifyPaystackWebhook(
  rawBody: Buffer,
  headers: Record<string, string | string[] | undefined>,
  secretKey: string,
  signingSecret: string | undefined,
  nowMs: number = Date.now()
): void {
  const newSig = getHeader(headers, 'paystack-signature')
  const legacySig = getHeader(headers, 'x-paystack-signature')

  // With a signing secret configured, the new header is authoritative: a bad
  // new signature is rejected, never retried against the legacy one.
  if (newSig && signingSecret) {
    verifyNewFormat(rawBody, newSig, signingSecret, nowMs)
    return
  }

  // No signing secret yet (it only exists once generated in the Paystack
  // dashboard): use the legacy signature, keyed with the secret key.
  if (legacySig) {
    verifyLegacyFormat(rawBody, legacySig, secretKey)
    return
  }

  if (newSig) {
    verifyNewFormat(rawBody, newSig, signingSecret, nowMs) // throws: not configured
    return
  }

  throw new WebhookSignatureError('Missing Paystack webhook signature header')
}

function getHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined {
  const val = headers[name.toLowerCase()] ?? headers[name]
  return Array.isArray(val) ? val[0] : val
}

function verifyNewFormat(
  rawBody: Buffer,
  sig: string,
  signingSecret: string | undefined,
  nowMs: number
): void {
  if (!signingSecret) {
    throw new WebhookSignatureError(
      'Paystack webhook signing secret (NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET) is not configured'
    )
  }

  // Parse "t=1234,v1=keyId:hexSig"
  const parts: Record<string, string> = {}
  for (const segment of sig.split(',')) {
    const eq = segment.indexOf('=')
    if (eq !== -1) parts[segment.slice(0, eq).trim()] = segment.slice(eq + 1).trim()
  }

  const tStr = parts['t']
  const v1 = parts['v1']

  if (!tStr || !v1) {
    throw new WebhookSignatureError('Malformed Paystack-Signature header')
  }

  const tSec = parseInt(tStr, 10)
  if (!Number.isFinite(tSec)) {
    throw new WebhookSignatureError('Invalid timestamp in Paystack-Signature')
  }

  const diffSec = Math.abs(nowMs / 1000 - tSec)
  if (diffSec > 300) {
    throw new WebhookSignatureError(
      `Paystack webhook timestamp is too old (${Math.round(diffSec)}s off, max 300s)`
    )
  }

  // v1 = "<keyId>:<hexSig>" — keyId selects which secret to use; we support one secret.
  const colonIdx = v1.indexOf(':')
  if (colonIdx === -1) {
    throw new WebhookSignatureError('Malformed v1 value in Paystack-Signature')
  }
  const hexSig = v1.slice(colonIdx + 1)

  const signedPayload = Buffer.from(`${tSec}.${rawBody.toString('utf8')}`)
  const expectedHex = createHmac('sha512', signingSecret).update(signedPayload).digest('hex')

  const expectedBuf = Buffer.from(expectedHex, 'hex')
  const actualBuf = Buffer.from(hexSig, 'hex')

  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    throw new WebhookSignatureError('Invalid Paystack-Signature')
  }
}

function verifyLegacyFormat(rawBody: Buffer, sig: string, secretKey: string): void {
  const expectedHex = createHmac('sha512', secretKey).update(rawBody).digest('hex')
  const expectedBuf = Buffer.from(expectedHex, 'hex')
  const actualBuf = Buffer.from(sig, 'hex')

  if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    throw new WebhookSignatureError('Invalid X-Paystack-Signature')
  }
}
