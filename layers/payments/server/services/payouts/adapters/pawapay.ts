import { randomUUID } from 'node:crypto'
import {
  assertPositiveInteger,
  errorMessage,
  type CreateRecipientInput,
  type CreateRecipientResult,
  type DisburseInput,
  type DisburseResult,
  type PayoutAdapter
} from '../types'

/**
 * PawaPay correspondent codes by country and network (PawaPay v1 payouts API,
 * as used by FloatIQ). Check https://docs.pawapay.io before switching a
 * country to PawaPay: the codes and API version may have moved on.
 */
const CORRESPONDENTS: Record<string, Record<string, string>> = {
  GH: {
    MTN: 'MTN_MOMO_GHA',
    Telecel: 'VODAFONE_GHA',
    Vodafone: 'VODAFONE_GHA',
    AT: 'AIRTELTIGO_GHA',
    AirtelTigo: 'AIRTELTIGO_GHA'
  },
  NG: { MTN: 'MTN_MOMO_NGA', Airtel: 'AIRTEL_MOMO_NGA', Glo: 'GLO_MOMO_NGA', '9mobile': '9MOBILE_MOMO_NGA' },
  KE: { Safaricom: 'MPESA_KEN' },
  UG: { MTN: 'MTN_MOMO_UGA', Airtel: 'AIRTEL_MOMO_UGA' },
  ZM: { MTN: 'MTN_MOMO_ZMB', Airtel: 'AIRTEL_MOMO_ZMB' },
  TZ: { Vodacom: 'VODACOM_TZA', Airtel: 'AIRTEL_MOMO_TZA', Tigo: 'TIGO_MOMO_TZA' }
}

/** PawaPay expects international digits without '+', e.g. 233241234567. */
export function normalizePawapayPhone(phone: string): string {
  return phone.replace(/[^\d]/g, '')
}

/** statementDescription: max 22 characters, letters, digits and spaces only. */
export function sanitizeDescription(reason: string): string {
  return reason.replace(/[^a-zA-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 22)
}

export function createPawapayPayoutAdapter(opts: { apiKey?: string; baseUrl?: string }): PayoutAdapter {
  const baseUrl = opts.baseUrl?.startsWith('http') ? opts.baseUrl : 'https://api.sandbox.pawapay.io'

  /** PawaPay has no recipient registration: the phone is the recipient. */
  async function createRecipient(input: CreateRecipientInput): Promise<CreateRecipientResult> {
    return { recipientCode: normalizePawapayPhone(input.phone) }
  }

  async function disburse(input: DisburseInput): Promise<DisburseResult> {
    assertPositiveInteger(input.amountPesewas)
    if (!opts.apiKey) {
      return { success: false, status: 'failed', providerTxId: null, provider: 'pawapay', fee: 0, error: 'PawaPay API key not configured' }
    }

    const correspondent = (CORRESPONDENTS[input.country] ?? {})[input.network]
    if (!correspondent) {
      return {
        success: false, status: 'failed', providerTxId: null, provider: 'pawapay', fee: 0,
        error: `No PawaPay correspondent for ${input.country}/${input.network}`
      }
    }

    try {
      const data = await $fetch<{
        payoutId: string
        status: string
        rejectionReason?: { rejectionCode: string; rejectionMessage: string } | string
      }>(`${baseUrl}/payouts`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
        body: {
          payoutId: input.reference,
          amount: (input.amountPesewas / 100).toFixed(2), // PawaPay expects major units as a string
          currency: input.currency,
          correspondent,
          recipient: { type: 'MSISDN', address: { value: normalizePawapayPhone(input.phone) } },
          customerTimestamp: new Date().toISOString(),
          statementDescription: sanitizeDescription(input.reason)
        }
      })

      const success = data.status === 'ACCEPTED' || data.status === 'COMPLETED'
      const rejection = typeof data.rejectionReason === 'object'
        ? `${data.rejectionReason.rejectionCode}: ${data.rejectionReason.rejectionMessage}`
        : (data.rejectionReason ?? `PawaPay payout ${data.status}`)

      return {
        success,
        status: data.status?.toLowerCase() ?? 'processing',
        providerTxId: data.payoutId ?? null,
        provider: 'pawapay',
        fee: 0,
        ...(success ? {} : { error: rejection })
      }
    } catch (err: unknown) {
      return { success: false, status: 'failed', providerTxId: null, provider: 'pawapay', fee: 0, error: errorMessage(err) }
    }
  }

  return {
    /** PawaPay payoutId must be a UUID (36 characters). */
    generateReference: () => randomUUID(),
    createRecipient,
    disburse
  }
}
