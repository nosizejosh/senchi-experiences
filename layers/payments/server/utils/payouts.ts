import { createPayoutService, type PayoutService } from '../services/payouts'

/**
 * The partner payout service, configured from runtime config.
 * Switched off unless NUXT_PAYOUTS_ENABLED=true.
 */
export function usePayoutService(): PayoutService {
  const config = useRuntimeConfig() as Record<string, unknown>
  const flag = config.payoutsEnabled

  return createPayoutService({
    enabled: flag === true || flag === 'true',
    paystackSecretKey: config.paystackSecretKey as string | undefined,
    flutterwaveSecretKey: config.flutterwaveSecretKey as string | undefined,
    pawapayApiKey: config.pawapayApiKey as string | undefined,
    pawapayBaseUrl: config.pawapayBaseUrl as string | undefined,
    gatewayDefault: config.payoutGatewayDefault as string | undefined,
    gatewayByCountry: { GH: config.payoutGatewayGh as string | undefined }
  })
}
