import { verifyPaystackWebhook, WebhookSignatureError } from '../../../utils/paystackWebhook'
import { verifyTransaction } from '../../../utils/paystack'
import { processWebhookIdempotent } from '~~/server/utils/webhookIdempotency'

const SUPPORTED_EVENTS = [
  'charge.success',
  'refund.processed',
  'refund.failed',
  'transfer.success',
  'transfer.failed',
  'transfer.reversed'
] as const
type SupportedEvent = typeof SUPPORTED_EVENTS[number]

export default defineEventHandler(async (event) => {
  // Read raw body — must be done before any other body access to preserve bytes for HMAC
  const rawBody = await readRawBody(event, false)
  if (!rawBody) {
    throw createError({ statusCode: 400, statusMessage: 'Empty request body' })
  }

  const rawBodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody as string)

  const config = useRuntimeConfig()
  const secretKey = (config as any).paystackSecretKey as string | undefined
  const signingSecret = (config as any).paystackWebhookSigningSecret as string | undefined

  if (!secretKey) {
    throw createError({ statusCode: 500, statusMessage: 'Paystack is not configured' })
  }

  // Verify webhook signature (new format with fallback to legacy)
  try {
    verifyPaystackWebhook(rawBodyBuf, getRequestHeaders(event), secretKey, signingSecret)
  } catch (err) {
    if (err instanceof WebhookSignatureError) {
      throw createError({ statusCode: 401, statusMessage: err.message })
    }
    throw err
  }

  let payload: { event: string; data: Record<string, unknown> }
  try {
    payload = JSON.parse(rawBodyBuf.toString('utf8'))
  } catch {
    throw createError({ statusCode: 400, statusMessage: 'Invalid JSON payload' })
  }

  const eventName = payload.event
  const eventData = payload.data

  // Silently accept but ignore unsupported events (Paystack may send many types)
  if (!SUPPORTED_EVENTS.includes(eventName as SupportedEvent)) {
    return { received: true }
  }

  // Idempotency key: event_name + paystack event data id (transaction id or refund id)
  const dataId = eventData?.id
  if (!dataId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing event data.id' })
  }
  const idempotencyKey = `${eventName}:${dataId}`

  await processWebhookIdempotent(
    idempotencyKey,
    'paystack',
    eventName,
    async () => {
      if (eventName === 'charge.success') {
        await handleChargeSuccess(event, eventData, secretKey!)
      } else if (eventName === 'refund.processed') {
        handleRefundProcessed(eventData)
      } else if (eventName === 'refund.failed') {
        handleRefundFailed(eventData)
      } else if (eventName.startsWith('transfer.')) {
        handleTransferEvent(eventName, eventData)
      }
    },
    // Store only what the dashboard needs: never the customer's email,
    // phone or card details (guest data stays with Paystack)
    {
      // Refund events carry their own id in data.reference; show the payment's
      reference: eventName.startsWith('refund.')
        ? (eventData.transaction_reference ?? (eventData.transaction as any)?.reference ?? eventData.reference ?? null)
        : (eventData.reference ?? null),
      amount: eventData.amount ?? null,
      currency: eventData.currency ?? null,
      status: eventData.status ?? null
    }
  )

  return { received: true }
})

/**
 * Verify the transaction server-side and confirm amount/currency/reference match
 * the values from the webhook payload before marking a booking paid.
 *
 * The browser never marks anything paid — only this server-side verification does.
 */
async function handleChargeSuccess(
  _event: ReturnType<typeof defineEventHandler> extends ((e: infer E) => unknown) ? E : never,
  data: Record<string, unknown>,
  secretKey: string
): Promise<void> {
  const webhookRef = data.reference as string
  const webhookAmount = data.amount as number
  const webhookCurrency = data.currency as string

  // Server-side re-verification: amount, currency, and reference must match our record
  const verified = await verifyTransaction(webhookRef, secretKey)

  if (verified.status !== 'success') {
    throw new Error(`Transaction ${webhookRef} is not successful (status: ${verified.status})`)
  }
  if (verified.amount !== webhookAmount) {
    throw new Error(
      `Amount mismatch for ${webhookRef}: webhook=${webhookAmount} verified=${verified.amount}`
    )
  }
  if (verified.currency !== webhookCurrency) {
    throw new Error(
      `Currency mismatch for ${webhookRef}: webhook=${webhookCurrency} verified=${verified.currency}`
    )
  }

  console.log(
    `[payments] charge.success verified: ref=${webhookRef} amount=${verified.amount} ${verified.currency} txId=${verified.transactionId}`
  )

  // TODO: Look up the booking by verified.metadata.booking_code and mark it paid.
  // This will be wired up when the bookings table is added in a later step.
}

function handleRefundProcessed(data: Record<string, unknown>): void {
  console.log(`[payments] refund.processed: id=${data.id} amount=${data.amount} ${data.currency}`)
  // TODO: Update the booking refund record when the bookings table is added.
}

function handleRefundFailed(data: Record<string, unknown>): void {
  console.log(`[payments] refund.failed: id=${data.id}`)
  // TODO: Alert or retry logic when the bookings table is added.
}

/**
 * Partner payout outcome (D12). Paystack sends transfer.success, transfer.failed
 * or transfer.reversed after POST /api/payments/payouts returns 'pending'.
 */
function handleTransferEvent(eventName: string, data: Record<string, unknown>): void {
  console.log(
    `[payments] ${eventName}: reference=${data.reference} transfer_code=${data.transfer_code} amount=${data.amount} ${data.currency}`
  )
  // TODO: Update the payout record and the partner's payout list when the
  // payouts table is added (slice 4). A failed or reversed payout must
  // reappear on the list as owed.
}
