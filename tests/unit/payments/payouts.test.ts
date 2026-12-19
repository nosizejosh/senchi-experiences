import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.stubGlobal('$fetch', vi.fn())

import { createPayoutService, resolvePayoutProvider } from '../../../layers/payments/server/services/payouts'
import { normalizePaystackPhone, paystackReference } from '../../../layers/payments/server/services/payouts/adapters/paystack'
import { sanitizeDescription, normalizePawapayPhone } from '../../../layers/payments/server/services/payouts/adapters/pawapay'

const base = {
  recipientCode: 'RCP_abc',
  amountPesewas: 45_000,
  currency: 'GHS',
  reference: 'snch_po_line-1_abcd1234',
  reason: 'Senchi payout: Dodi cruise 21 Feb',
  country: 'GH',
  phone: '+233241234567',
  network: 'MTN',
  recipientName: 'Dodi World'
}

beforeEach(() => {
  vi.mocked($fetch).mockReset()
})

describe('resolvePayoutProvider', () => {
  it('routes Ghana and Nigeria to Paystack, others to Flutterwave', () => {
    expect(resolvePayoutProvider('GH', { enabled: true })).toBe('paystack')
    expect(resolvePayoutProvider('NG', { enabled: true })).toBe('paystack')
    expect(resolvePayoutProvider('KE', { enabled: true })).toBe('flutterwave')
  })

  it('uses the per-country override before the global one', () => {
    const cfg = { enabled: true, gatewayDefault: 'flutterwave', gatewayByCountry: { GH: 'pawapay' } }
    expect(resolvePayoutProvider('GH', cfg)).toBe('pawapay')
    expect(resolvePayoutProvider('KE', cfg)).toBe('flutterwave')
  })

  it('ignores unknown gateway names', () => {
    expect(resolvePayoutProvider('GH', { enabled: true, gatewayDefault: 'stripe' })).toBe('paystack')
  })
})

describe('master switch', () => {
  it('disburse returns disabled and calls no provider when switched off', async () => {
    const svc = createPayoutService({ enabled: false, paystackSecretKey: 'sk_test_x' })
    const result = await svc.disburse(base)
    expect(result.success).toBe(false)
    expect(result.status).toBe('disabled')
    expect(result.provider).toBe('disabled')
    expect($fetch).not.toHaveBeenCalled()
  })

  it('createRecipient refuses when switched off', () => {
    const svc = createPayoutService({ enabled: false, paystackSecretKey: 'sk_test_x' })
    expect(() => svc.createRecipient({ name: 'A', phone: '0241234567', network: 'MTN', country: 'GH' })).toThrow('switched off')
    expect($fetch).not.toHaveBeenCalled()
  })
})

describe('Paystack payouts', () => {
  const svc = createPayoutService({ enabled: true, paystackSecretKey: 'sk_test_x' })

  it('normalises Ghana numbers to local format', () => {
    expect(normalizePaystackPhone('+233241234567', 'GH')).toBe('0241234567')
    expect(normalizePaystackPhone('233 24 123 4567', 'GH')).toBe('0241234567')
    expect(normalizePaystackPhone('0241234567', 'GH')).toBe('0241234567')
  })

  it('creates a mobile-money recipient with the network bank code and GHS', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: true, data: { recipient_code: 'RCP_123' } })
    const r = await svc.createRecipient({ name: 'Afrikiko', phone: '+233201234567', network: 'Telecel', country: 'GH' })
    expect(r.recipientCode).toBe('RCP_123')
    const [url, opts] = vi.mocked($fetch).mock.calls[0]
    expect(url).toBe('https://api.paystack.co/transferrecipient')
    expect(opts?.body).toMatchObject({ type: 'mobile_money', account_number: '0201234567', bank_code: 'VOD', currency: 'GHS' })
  })

  it('sends the amount in pesewas unchanged', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: true, data: { transfer_code: 'TRF_1', status: 'pending' } })
    const result = await svc.disburse(base)
    const [url, opts] = vi.mocked($fetch).mock.calls[0]
    expect(url).toBe('https://api.paystack.co/transfer')
    expect((opts?.body as Record<string, unknown>).amount).toBe(45_000)
    expect(result).toMatchObject({ success: true, status: 'pending', providerTxId: 'TRF_1', provider: 'paystack' })
  })

  it('rejects non-integer or non-positive amounts', async () => {
    await expect(svc.disburse({ ...base, amountPesewas: 100.5 })).rejects.toThrow('positive integer')
    await expect(svc.disburse({ ...base, amountPesewas: 0 })).rejects.toThrow('positive integer')
  })

  it('returns a failure instead of throwing on an API error', async () => {
    vi.mocked($fetch).mockRejectedValue({ data: { message: 'Insufficient balance' } })
    const result = await svc.disburse(base)
    expect(result).toMatchObject({ success: false, status: 'failed', error: 'Insufficient balance' })
  })

  it('fails cleanly without a secret key', async () => {
    const noKey = createPayoutService({ enabled: true })
    const result = await noKey.disburse(base)
    expect(result.success).toBe(false)
    expect($fetch).not.toHaveBeenCalled()
  })

  it('builds references Paystack accepts: lowercase, safe characters, 16 to 50 long', () => {
    const ref = paystackReference('Booking SNCH-001 / Line 2 with a very long description')
    expect(ref).toMatch(/^[a-z0-9_-]{16,50}$/)
    expect(paystackReference('x')).not.toBe(paystackReference('x'))
  })
})

describe('Flutterwave payouts', () => {
  it('converts pesewas to cedis and uses the partner name', async () => {
    const svc = createPayoutService({ enabled: true, gatewayByCountry: { GH: 'flutterwave' }, flutterwaveSecretKey: 'FLWSECK_TEST' })
    vi.mocked($fetch).mockResolvedValue({ status: 'success', data: { id: 99, status: 'NEW' } })
    const result = await svc.disburse(base)
    const body = vi.mocked($fetch).mock.calls[0][1]?.body as Record<string, unknown>
    expect(body.amount).toBe(450)
    expect(body.beneficiary_name).toBe('Dodi World')
    expect(result).toMatchObject({ success: true, providerTxId: '99', provider: 'flutterwave' })
  })
})

describe('PawaPay payouts', () => {
  const svc = createPayoutService({ enabled: true, gatewayByCountry: { GH: 'pawapay' }, pawapayApiKey: 'pp_test' })

  it('sends major units as a 2-decimal string, the right correspondent and a clean description', async () => {
    vi.mocked($fetch).mockResolvedValue({ payoutId: 'uuid', status: 'ACCEPTED' })
    const result = await svc.disburse({ ...base, network: 'Telecel', amountPesewas: 12_345 })
    const [url, opts] = vi.mocked($fetch).mock.calls[0]
    expect(url).toBe('https://api.sandbox.pawapay.io/payouts')
    const body = opts?.body as Record<string, unknown>
    expect(body.amount).toBe('123.45')
    expect(body.correspondent).toBe('VODAFONE_GHA')
    expect(body.recipient.address.value).toBe('233241234567')
    expect(body.statementDescription.length).toBeLessThanOrEqual(22)
    expect(result.success).toBe(true)
  })

  it('uses UUID references', () => {
    expect(svc.generateReference('GH', 'anything')).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('fails for an unknown network without calling PawaPay', async () => {
    const result = await svc.disburse({ ...base, network: 'Unknown' })
    expect(result.success).toBe(false)
    expect($fetch).not.toHaveBeenCalled()
  })

  it('reports a rejection reason', async () => {
    vi.mocked($fetch).mockResolvedValue({ payoutId: 'u', status: 'REJECTED', rejectionReason: { rejectionCode: 'INVALID_RECIPIENT', rejectionMessage: 'Bad number' } })
    const result = await svc.disburse(base)
    expect(result).toMatchObject({ success: false, error: 'INVALID_RECIPIENT: Bad number' })
  })

  it('helpers clean phone and description', () => {
    expect(normalizePawapayPhone('+233 24 123 4567')).toBe('233241234567')
    expect(sanitizeDescription('Payout: Dodi cruise (21/02) — thanks!')).toMatch(/^[a-zA-Z0-9 ]{1,22}$/)
  })
})

describe('transfer OTP approval (D25)', () => {
  const svc = () => createPayoutService({ enabled: true, paystackSecretKey: 'sk_test_x' })

  it('finalizes a held transfer with the code', async () => {
    vi.mocked($fetch).mockResolvedValueOnce({ status: true, message: 'Transfer has been queued', data: { status: 'pending' } })
    const r = await svc().finalizeOtp('GH', 'TRF_abc123', '928783')
    expect(r).toEqual({ success: true, status: 'pending' })
    const [url, opts] = vi.mocked($fetch).mock.calls[0] as [string, { body?: unknown, method?: string, headers?: Record<string, string> }]
    expect(url).toBe('https://api.paystack.co/transfer/finalize_transfer')
    expect(opts.body).toEqual({ transfer_code: 'TRF_abc123', otp: '928783' })
  })

  it('reports a wrong code without throwing', async () => {
    vi.mocked($fetch).mockRejectedValueOnce(Object.assign(new Error('400'), { data: { message: 'Invalid OTP' } }))
    const r = await svc().finalizeOtp('GH', 'TRF_abc123', '000000')
    expect(r.success).toBe(false)
    expect(r.status).toBe('otp')
  })

  it('resends the code with reason resend_otp', async () => {
    vi.mocked($fetch).mockResolvedValueOnce({ status: true, message: 'OTP has been resent' })
    const r = await svc().resendOtp('GH', 'TRF_abc123')
    expect(r.success).toBe(true)
    expect((vi.mocked($fetch).mock.calls[0] as [string, { body?: unknown }])[1].body).toEqual({ transfer_code: 'TRF_abc123', reason: 'resend_otp' })
  })

  it('refuses while payouts are switched off', async () => {
    const r = await createPayoutService({ enabled: false, paystackSecretKey: 'sk_test_x' }).finalizeOtp('GH', 'TRF_abc123', '928783')
    expect(r.status).toBe('disabled')
    expect($fetch).not.toHaveBeenCalled()
  })
})
