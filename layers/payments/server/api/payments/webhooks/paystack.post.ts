import { paymentEvent } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { verifyPaystackWebhook, WebhookSignatureError } from '../../../utils/paystackWebhook'
import { noticeData, PAYSTACK_EVENTS } from '../../../../../booking/shared/utils/settle'
import { queuePaymentEvent } from '../../../../../booking/server/utils/paymentJobs'

/**
 * POST /api/payments/webhooks/paystack — public, guarded by Paystack's
 * signature (D27 rule 1). TRD Payments step 3 (#37): check the signature,
 * store the notice (references, amounts and statuses only, never the
 * customer), answer 200 at once, and process it in the `payments.event` job.
 * A repeat delivery has the same event name and data id, so it is stored
 * once and processed once; it still gets 200 so Paystack stops retrying.
 * Unsupported events are answered 200 and not stored.
 */
export default defineEventHandler(async (event) => {
  // Read raw body — must be done before any other body access to preserve bytes for HMAC
  const rawBody = await readRawBody(event, false)
  if (!rawBody) throw createError({ statusCode: 400, statusMessage: 'Empty request body' })
  const rawBodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody as string)

  const config = useRuntimeConfig()
  const secretKey = String(config.paystackSecretKey || '')
  const signingSecret = String(config.paystackWebhookSigningSecret || '') || undefined
  if (!secretKey) throw createError({ statusCode: 500, statusMessage: 'Paystack is not configured' })

  try {
    verifyPaystackWebhook(rawBodyBuf, getRequestHeaders(event), secretKey, signingSecret)
  }
  catch (err) {
    if (err instanceof WebhookSignatureError) throw createError({ statusCode: 401, statusMessage: err.message })
    throw err
  }

  let payload: { event?: string, data?: Record<string, unknown> }
  try {
    payload = JSON.parse(rawBodyBuf.toString('utf8'))
  }
  catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON payload' })
  }
  const name = String(payload.event ?? '')
  if (!(PAYSTACK_EVENTS as readonly string[]).includes(name)) return { received: true }
  if (!payload.data?.id) throw createError({ statusCode: 400, statusMessage: 'Missing event data.id' })

  const n = noticeData(name, payload.data)
  const [row] = await getAdminDB().insert(paymentEvent).values({
    eventKey: n.key,
    eventType: name,
    reference: n.reference,
    amountPesewas: n.data.amount,
    currency: n.data.currency,
    providerStatus: n.data.status,
    data: n.data
  }).onConflictDoNothing({ target: paymentEvent.eventKey }).returning({ id: paymentEvent.id })

  if (!row) return { received: true, duplicate: true }
  // Never fails the answer: if the queue is down, the five-minute sweep queues it
  await queuePaymentEvent(row.id)
  return { received: true }
})
