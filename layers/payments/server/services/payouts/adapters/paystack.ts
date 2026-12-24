import { randomUUID } from 'node:crypto'
import {
  assertPositiveInteger,
  errorMessage,
  type CreateRecipientInput,
  type CreateRecipientResult,
  type DisburseInput,
  type DisburseResult,
  type PayoutAdapter,
  type OtpResult,
  type TransferCheck
} from '../types'
import { paystackBase } from '../../../utils/paystack'
import { LIVE_KEY_REFUSED, paystackKeyMode } from '../../../utils/liveKeys'

/** Paystack mobile-money "bank" codes for Ghana. */
const BANK_CODES: Record<string, string> = {
  MTN: 'MTN',
  Telecel: 'VOD',
  Vodafone: 'VOD',
  AT: 'ATL',
  AirtelTigo: 'ATL'
}

const COUNTRY_PREFIX: Record<string, string> = { GH: '233', NG: '234' }
const COUNTRY_CURRENCY: Record<string, string> = { GH: 'GHS', NG: 'NGN' }

/** Paystack wants the local format, e.g. 0241234567. */
export function normalizePaystackPhone(phone: string, country: string): string {
  const digits = phone.replace(/[^\d]/g, '')
  const prefix = COUNTRY_PREFIX[country]
  if (prefix && digits.startsWith(prefix)) return '0' + digits.slice(prefix.length)
  return digits
}

/**
 * Paystack transfer references: lowercase letters, digits, '-' and '_',
 * 16 to 50 characters.
 */
export function paystackReference(seed: string): string {
  const clean = seed.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 30)
  return `snch_po_${clean}_${randomUUID().replace(/-/g, '').slice(0, 8)}`.slice(0, 50)
}

export function createPaystackPayoutAdapter(opts: { secretKey?: string }): PayoutAdapter {
  // Paystack, or the smoke test's stand-in (test key and localhost only, #37)
  const api = (path: string) => `${paystackBase(opts.secretKey ?? '')}${path}`
  async function createRecipient(input: CreateRecipientInput): Promise<CreateRecipientResult> {
    if (!opts.secretKey) throw new Error('Paystack secret key not configured')

    const data = await $fetch<{ status: boolean; message?: string; data: { recipient_code: string } }>(
      api('/transferrecipient'),
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
        body: {
          type: 'mobile_money',
          name: input.name,
          account_number: normalizePaystackPhone(input.phone, input.country),
          bank_code: BANK_CODES[input.network] ?? input.network,
          currency: COUNTRY_CURRENCY[input.country] ?? 'GHS'
        }
      }
    )

    if (!data.status) throw new Error(data.message ?? 'Paystack createRecipient failed')
    return { recipientCode: data.data.recipient_code }
  }

  /**
   * POST /subaccount (#67, D290). `percentage_charge` is the main account's
   * share when a payment names only the subaccount; ours always send flat
   * shares, so it is 99: a payment that forgot them would keep nearly everything here.
   */
  async function createSubaccount(input: CreateRecipientInput & { businessName: string }): Promise<{ subaccountCode: string }> {
    if (!opts.secretKey) throw new Error('Paystack secret key not configured')
    const data = await $fetch<{ status: boolean, message?: string, data?: { subaccount_code?: string } }>(api('/subaccount'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
      body: {
        business_name: input.businessName.slice(0, 100),
        settlement_bank: BANK_CODES[input.network] ?? input.network,
        account_number: normalizePaystackPhone(input.phone, input.country),
        percentage_charge: 99
      }
    })
    if (!data.status || !data.data?.subaccount_code) throw new Error(data.message ?? 'Paystack createSubaccount failed')
    return { subaccountCode: data.data.subaccount_code }
  }

  async function disburse(input: DisburseInput): Promise<DisburseResult> {
    assertPositiveInteger(input.amountPesewas)
    if (!opts.secretKey) {
      return { success: false, status: 'failed', providerTxId: null, provider: 'paystack', fee: 0, error: 'Paystack secret key not configured' }
    }
    // A live key outside production (D132) is a clear no: nothing is sent, so never "unclear"
    if (paystackKeyMode(opts.secretKey) === 'refused') {
      return { success: false, status: 'failed', providerTxId: null, provider: 'paystack', fee: 0, error: LIVE_KEY_REFUSED }
    }

    try {
      const data = await $fetch<{ status: boolean; message?: string; data: { transfer_code: string; status: string } }>(
        api('/transfer'),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
          body: {
            source: 'balance',
            amount: input.amountPesewas, // already pesewas
            recipient: input.recipientCode,
            reason: input.reason.slice(0, 100),
            reference: input.reference,
            currency: input.currency
          },
          // No answer in 30 seconds is an unclear answer, not a hang: the payout stays sending until a check
          timeout: 30_000
        }
      )

      if (!data.status) {
        return { success: false, status: 'failed', providerTxId: null, provider: 'paystack', fee: 0, error: data.message ?? 'Paystack transfer failed' }
      }

      return {
        success: true,
        // 'pending' or 'success'; 'otp' means the account still has transfer OTP switched on
        status: data.data.status ?? 'pending',
        providerTxId: data.data.transfer_code,
        provider: 'paystack',
        fee: 0
      }
    } catch (err: unknown) {
      // A 4xx is Paystack saying no; no reply or a 5xx may mean the transfer went out (#46)
      const code = (err as { statusCode?: number, response?: { status?: number } })?.response?.status ?? (err as { statusCode?: number })?.statusCode
      const unclear = !code || code >= 500
      return { success: false, status: 'failed', providerTxId: null, provider: 'paystack', fee: 0, error: errorMessage(err), ...(unclear ? { unclear: true } : {}) }
    }
  }

  /** GET /transfer/verify/:reference (#46): the transfer as Paystack has it now */
  async function verify(reference: string): Promise<TransferCheck> {
    if (!opts.secretKey) throw new Error('Paystack secret key not configured')
    try {
      const data = await $fetch<{ status: boolean, data?: { status?: string, transfer_code?: string, amount?: number } }>(
        api(`/transfer/verify/${encodeURIComponent(reference)}`),
        { headers: { Authorization: `Bearer ${opts.secretKey}` } }
      )
      return { status: data.data?.status ?? 'unknown', transferCode: data.data?.transfer_code ?? null, amountPesewas: data.data?.amount ?? null }
    }
    catch (err: unknown) {
      const code = (err as { response?: { status?: number } })?.response?.status
      // Paystack answers an unknown reference with 404 ("Transfer not found")
      if (code === 404) return { status: 'not_found', transferCode: null, amountPesewas: null }
      throw err
    }
  }

  /** POST /transfer/finalize_transfer: approve an 'otp' transfer (D25) */
  async function finalizeOtp(transferCode: string, otp: string): Promise<OtpResult> {
    if (!opts.secretKey) return { success: false, status: 'failed', error: 'Paystack secret key not configured' }
    try {
      const data = await $fetch<{ status: boolean; message?: string; data?: { status?: string } }>(
        api('/transfer/finalize_transfer'),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
          body: { transfer_code: transferCode, otp }
        }
      )
      if (!data.status) return { success: false, status: 'otp', error: data.message ?? 'OTP not accepted' }
      return { success: true, status: data.data?.status ?? 'pending' }
    } catch (err: unknown) {
      return { success: false, status: 'otp', error: errorMessage(err) }
    }
  }

  /** POST /transfer/resend_otp (D25) */
  async function resendOtp(transferCode: string): Promise<OtpResult> {
    if (!opts.secretKey) return { success: false, status: 'failed', error: 'Paystack secret key not configured' }
    try {
      const data = await $fetch<{ status: boolean; message?: string }>(
        api('/transfer/resend_otp'),
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
          body: { transfer_code: transferCode, reason: 'resend_otp' }
        }
      )
      if (!data.status) return { success: false, status: 'otp', error: data.message ?? 'Could not resend the OTP' }
      return { success: true, status: 'otp' }
    } catch (err: unknown) {
      return { success: false, status: 'otp', error: errorMessage(err) }
    }
  }

  return { generateReference: paystackReference, createRecipient, createSubaccount, disburse, finalizeOtp, resendOtp, verify }
}
