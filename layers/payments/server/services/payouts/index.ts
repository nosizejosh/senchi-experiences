/**
 * Partner payout service: multi-gateway mobile-money disbursements.
 *
 * Ported from FloatIQ (see types.ts). Callers work against PayoutAdapter only;
 * provider quirks stay inside adapters/.
 *
 * Gateway selection, resolved at call time:
 *   1. Per-country override:  NUXT_PAYOUT_GATEWAY_GH=pawapay
 *   2. Global override:       NUXT_PAYOUT_GATEWAY_DEFAULT=pawapay
 *   3. Built-in routing:      GH/NG → paystack, others → flutterwave
 *
 * Master switch: NUXT_PAYOUTS_ENABLED=true. When false (the default), disburse()
 * returns a 'disabled' result and no provider is called. Phase 0 pays partners
 * by hand from the weekly payout list (docs/decisions.md D12).
 */

import { createPaystackPayoutAdapter } from './adapters/paystack'
import { createFlutterwavePayoutAdapter } from './adapters/flutterwave'
import { createPawapayPayoutAdapter } from './adapters/pawapay'
import { payoutGatewayRefused } from '../../utils/liveKeys'
import {
  PAYOUT_PROVIDERS,
  type CreateRecipientInput,
  type DisburseInput,
  type DisburseResult,
  type PayoutAdapter,
  type PayoutConfig,
  type PayoutProvider
} from './types'

export type * from './types'

export function resolvePayoutProvider(country: string, config: PayoutConfig): PayoutProvider {
  const countryOverride = config.gatewayByCountry?.[country.toUpperCase()]?.toLowerCase() as PayoutProvider | undefined
  if (countryOverride && PAYOUT_PROVIDERS.includes(countryOverride)) return countryOverride

  const globalOverride = config.gatewayDefault?.toLowerCase() as PayoutProvider | undefined
  if (globalOverride && PAYOUT_PROVIDERS.includes(globalOverride)) return globalOverride

  if (country === 'GH' || country === 'NG') return 'paystack'
  return 'flutterwave'
}

export function createPayoutService(config: PayoutConfig) {
  const adapters: Record<PayoutProvider, PayoutAdapter> = {
    paystack: createPaystackPayoutAdapter({ secretKey: config.paystackSecretKey }),
    flutterwave: createFlutterwavePayoutAdapter({ secretKey: config.flutterwaveSecretKey }),
    pawapay: createPawapayPayoutAdapter({ apiKey: config.pawapayApiKey, baseUrl: config.pawapayBaseUrl })
  }

  const adapterFor = (country: string) => adapters[resolvePayoutProvider(country, config)]
  // Live keys on the other gateways are refused outside production too (D132); Paystack's adapter checks its own
  const refused = (country: string) => payoutGatewayRefused(resolvePayoutProvider(country, config), config)

  return {
    enabled: config.enabled,
    resolveProvider: (country: string) => resolvePayoutProvider(country, config),
    getAdapter: adapterFor,

    generateReference(country: string, seed: string): string {
      return adapterFor(country).generateReference(seed)
    },

    createRecipient(input: CreateRecipientInput) {
      if (!config.enabled) throw new Error('Payouts are switched off (NUXT_PAYOUTS_ENABLED is not true)')
      const no = refused(input.country)
      if (no) throw new Error(no)
      return adapterFor(input.country).createRecipient(input)
    },

    /** A subaccount for splitting guests' payments (#67); null where the provider has none */
    async createSubaccount(input: CreateRecipientInput & { businessName: string }): Promise<string | null> {
      if (!config.enabled) throw new Error('Payouts are switched off (NUXT_PAYOUTS_ENABLED is not true)')
      const no = refused(input.country)
      if (no) throw new Error(no)
      return (await adapterFor(input.country).createSubaccount?.(input))?.subaccountCode ?? null
    },

    async disburse(input: DisburseInput): Promise<DisburseResult> {
      if (!config.enabled) {
        return { success: false, status: 'disabled', providerTxId: null, provider: 'disabled', fee: 0, error: 'Payouts are switched off (NUXT_PAYOUTS_ENABLED is not true)' }
      }
      const no = refused(input.country)
      if (no) return { success: false, status: 'failed', providerTxId: null, provider: resolvePayoutProvider(input.country, config), fee: 0, error: no }
      return adapterFor(input.country).disburse(input)
    },

    /** The transfer with our reference, as the provider has it now (#46). Read-only, so it works with payouts off too */
    async verify(country: string, reference: string) {
      const adapter = adapterFor(country)
      if (!adapter.verify) throw new Error('This payout provider cannot be asked about a transfer')
      return adapter.verify(reference)
    },

    /** Approve a transfer held for an OTP (D25). */
    async finalizeOtp(country: string, transferCode: string, otp: string) {
      if (!config.enabled) return { success: false, status: 'disabled', error: 'Payouts are switched off (NUXT_PAYOUTS_ENABLED is not true)' }
      const adapter = adapterFor(country)
      if (!adapter.finalizeOtp) return { success: false, status: 'failed', error: 'This payout provider has no OTP approval' }
      return adapter.finalizeOtp(transferCode, otp)
    },

    async resendOtp(country: string, transferCode: string) {
      if (!config.enabled) return { success: false, status: 'disabled', error: 'Payouts are switched off (NUXT_PAYOUTS_ENABLED is not true)' }
      const adapter = adapterFor(country)
      if (!adapter.resendOtp) return { success: false, status: 'failed', error: 'This payout provider has no OTP approval' }
      return adapter.resendOtp(transferCode)
    }
  }
}

export type PayoutService = ReturnType<typeof createPayoutService>
