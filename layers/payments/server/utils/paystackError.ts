/**
 * Turn a failed Paystack call into a 502 carrying Paystack's own message
 * (e.g. "Invalid key", "Duplicate Transaction Reference"), so the admin sees
 * why instead of a bare "Server Error". Never includes the key.
 */
export function paystackError(e: any): never {
  const message = e?.data?.message || e?.message || 'Paystack request failed'
  console.error('[payments] Paystack call failed:', message)
  throw createError({ statusCode: 502, statusMessage: 'Paystack error', message: `Paystack: ${message}` })
}
