/**
 * Partner payouts (mobile-money disbursements), ported from FloatIQ's payment
 * service (nosizejosh/eezifloat_backend, server/services/payment).
 *
 * Senchi rules applied in the port:
 * - Amounts are integers in pesewas (minor units). Adapters convert for
 *   providers that expect major units.
 * - Provider keys come from runtime config passed in, never read from
 *   process.env inside an adapter, and are never logged.
 * - Payouts are switched off unless `payoutsEnabled` is true (see index.ts).
 */

export type PayoutProvider = 'paystack' | 'flutterwave' | 'pawapay'

export const PAYOUT_PROVIDERS: PayoutProvider[] = ['paystack', 'flutterwave', 'pawapay']

/** Ghana networks: MTN, Telecel (formerly Vodafone), AT (formerly AirtelTigo). */
export type MomoNetwork = 'MTN' | 'Telecel' | 'Vodafone' | 'AT' | 'AirtelTigo' | string

export interface CreateRecipientInput {
  name: string
  phone: string
  network: MomoNetwork
  /** ISO 3166-1 alpha-2, e.g. GH */
  country: string
}

export interface CreateRecipientResult {
  recipientCode: string
}

export interface DisburseInput {
  recipientCode: string
  /** Amount in pesewas (or the currency's minor unit), positive integer. */
  amountPesewas: number
  currency: string
  /** Provider-agnostic reference from the adapter's generateReference(). */
  reference: string
  /** Human-readable reason; each adapter sanitizes/truncates it. */
  reason: string
  country: string
  phone: string
  network: MomoNetwork
  /** Partner's name, used where a provider wants a beneficiary name. */
  recipientName?: string
}

export interface DisburseResult {
  success: boolean
  status: string
  providerTxId: string | null
  provider: PayoutProvider | 'disabled'
  fee: number
  error?: string
  /** No clear answer (no reply, a 5xx): the transfer may have gone out, so never send again before checking (#46) */
  unclear?: boolean
}

/** A transfer as the provider has it now (#46): checked before a payout is marked paid or failed */
export interface TransferCheck {
  /** success | failed | reversed | pending | otp | abandoned | not_found … as the provider says */
  status: string
  transferCode: string | null
  amountPesewas: number | null
}

/**
 * Each provider implements this interface. All provider-specific constraints
 * (reference format, phone normalisation, description character set) live
 * inside the adapter, never in the calling code.
 */
export interface OtpResult {
  success: boolean
  /** Provider status after the call, e.g. 'pending', 'success', 'otp' */
  status: string
  error?: string
}

export interface PayoutAdapter {
  /** Provider-compatible, unique reference seeded from our payout id. */
  generateReference(seed: string): string
  createRecipient(input: CreateRecipientInput): Promise<CreateRecipientResult>
  /** The same account as a subaccount a guest's payment can be split to (#67, D290); undefined where the provider has no split */
  createSubaccount?(input: CreateRecipientInput & { businessName: string }): Promise<{ subaccountCode: string }>
  disburse(input: DisburseInput): Promise<DisburseResult>
  /**
   * Approve a transfer held for an OTP (D25). Paystack holds API transfers with
   * status 'otp' while transfer approval is on; the code goes to the business
   * owner's phone. Adapters without OTP approval leave these undefined.
   */
  finalizeOtp?(transferCode: string, otp: string): Promise<OtpResult>
  resendOtp?(transferCode: string): Promise<OtpResult>
  /** The transfer with our reference, as the provider has it now (#46); throws when it can't be asked */
  verify?(reference: string): Promise<TransferCheck>
}

export interface PayoutConfig {
  /** Master switch. false (default) = no provider is ever called. */
  enabled: boolean
  paystackSecretKey?: string
  flutterwaveSecretKey?: string
  pawapayApiKey?: string
  /** Defaults to the PawaPay sandbox when unset. */
  pawapayBaseUrl?: string
  /** Global gateway override, e.g. 'pawapay'. */
  gatewayDefault?: string
  /** Per-country overrides, e.g. { GH: 'paystack' }. */
  gatewayByCountry?: Record<string, string | undefined>
}

export function assertPositiveInteger(amountPesewas: number): void {
  if (!Number.isInteger(amountPesewas) || amountPesewas <= 0) {
    throw new Error('amountPesewas must be a positive integer')
  }
}

export function errorMessage(err: unknown): string {
  const fetchErr = err as { data?: { message?: string } }
  return fetchErr?.data?.message ?? (err instanceof Error ? err.message : String(err))
}
