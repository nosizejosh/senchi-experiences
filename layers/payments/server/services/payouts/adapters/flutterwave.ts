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
 * Ported from FloatIQ as-is apart from pesewas conversion and the beneficiary
 * name. Not used for Ghana by default (Paystack is); check Flutterwave's
 * current mobile-money bank codes before switching a country to it.
 */
export function createFlutterwavePayoutAdapter(opts: { secretKey?: string }): PayoutAdapter {
  async function createRecipient(input: CreateRecipientInput): Promise<CreateRecipientResult> {
    if (!opts.secretKey) throw new Error('Flutterwave secret key not configured')

    const data = await $fetch<{ status: string; data: { id: number } }>(
      'https://api.flutterwave.com/v3/beneficiaries',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
        body: {
          account_bank: input.network,
          account_number: input.phone,
          beneficiary_name: input.name
        }
      }
    )

    if (data.status !== 'success') throw new Error('Flutterwave createRecipient failed')
    return { recipientCode: String(data.data.id) }
  }

  async function disburse(input: DisburseInput): Promise<DisburseResult> {
    assertPositiveInteger(input.amountPesewas)
    if (!opts.secretKey) {
      return { success: false, status: 'failed', providerTxId: null, provider: 'flutterwave', fee: 0, error: 'Flutterwave secret key not configured' }
    }

    try {
      const data = await $fetch<{ status: string; data: { id: number; status: string } }>(
        'https://api.flutterwave.com/v3/transfers',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${opts.secretKey}`, 'Content-Type': 'application/json' },
          body: {
            account_bank: input.network,
            account_number: input.phone,
            amount: input.amountPesewas / 100, // Flutterwave expects major units
            currency: input.currency,
            narration: input.reason,
            reference: input.reference,
            beneficiary_name: input.recipientName ?? input.phone
          }
        }
      )

      if (data.status !== 'success') {
        return { success: false, status: 'failed', providerTxId: null, provider: 'flutterwave', fee: 0, error: 'Flutterwave transfer failed' }
      }

      return {
        success: true,
        status: data.data.status ?? 'processing',
        providerTxId: String(data.data.id),
        provider: 'flutterwave',
        fee: 0
      }
    } catch (err: unknown) {
      return { success: false, status: 'failed', providerTxId: null, provider: 'flutterwave', fee: 0, error: errorMessage(err) }
    }
  }

  return {
    generateReference: (seed) => `snch_po_${seed.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 30)}_${randomUUID().slice(0, 8)}`,
    createRecipient,
    disburse
  }
}
