import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock $fetch before importing the module under test
vi.stubGlobal('$fetch', vi.fn())

import {
  initializeCheckout,
  verifyTransaction,
  createRefund
} from '../../../layers/payments/server/utils/paystack'

const SECRET = 'sk_test_abc123'

beforeEach(() => {
  vi.mocked($fetch).mockReset()
})

describe('initializeCheckout', () => {
  it('returns authorization URL and reference', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'Authorization URL created',
      data: {
        authorization_url: 'https://checkout.paystack.com/abc',
        access_code: 'access_abc',
        reference: 'SNCH-001-1'
      }
    })

    const result = await initializeCheckout(
      { amountPesewas: 10000, email: 'guest@example.com', reference: 'SNCH-001-1', bookingCode: 'SNCH-001' },
      SECRET
    )

    expect(result.authorizationUrl).toBe('https://checkout.paystack.com/abc')
    expect(result.reference).toBe('SNCH-001-1')
    expect(result.accessCode).toBe('access_abc')
  })

  it('sends amount in pesewas, currency GHS, channels mobile_money and card', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'Authorization URL created',
      data: { authorization_url: 'https://checkout.paystack.com/x', access_code: 'x', reference: 'REF-1' }
    })

    await initializeCheckout(
      { amountPesewas: 50000, email: 'a@b.com', reference: 'REF-1', bookingCode: 'SNCH-002' },
      SECRET
    )

    const callBody = vi.mocked($fetch).mock.calls[0][1]?.body as Record<string, unknown>
    expect(callBody.amount).toBe(50000)
    expect(callBody.currency).toBe('GHS')
    expect(callBody.channels).toEqual(['mobile_money', 'card'])
    expect((callBody.metadata as Record<string, unknown>).booking_code).toBe('SNCH-002')
  })

  it('includes reference in payload exactly as provided', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'ok',
      data: { authorization_url: 'https://url', access_code: 'ac', reference: 'SNCH-003-2' }
    })

    await initializeCheckout(
      { amountPesewas: 100, email: 'x@y.com', reference: 'SNCH-003-2', bookingCode: 'SNCH-003' },
      SECRET
    )

    const callBody = vi.mocked($fetch).mock.calls[0][1]?.body as Record<string, unknown>
    expect(callBody.reference).toBe('SNCH-003-2')
  })

  it('throws when Paystack returns status false', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: false, message: 'Invalid email', data: null })
    await expect(
      initializeCheckout(
        { amountPesewas: 100, email: 'bad', reference: 'REF', bookingCode: 'B' },
        SECRET
      )
    ).rejects.toThrow('Invalid email')
  })

  it('throws when amountPesewas is not an integer', async () => {
    await expect(
      initializeCheckout(
        { amountPesewas: 100.5, email: 'a@b.com', reference: 'REF', bookingCode: 'B' },
        SECRET
      )
    ).rejects.toThrow('positive integer')
  })

  it('throws when amountPesewas is zero', async () => {
    await expect(
      initializeCheckout(
        { amountPesewas: 0, email: 'a@b.com', reference: 'REF', bookingCode: 'B' },
        SECRET
      )
    ).rejects.toThrow('positive integer')
  })
})

describe('verifyTransaction', () => {
  it('returns transaction details on success', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'Verification successful',
      data: {
        status: 'success',
        amount: 10000,
        currency: 'GHS',
        reference: 'SNCH-001-1',
        id: 302961,
        paid_at: '2024-01-01T12:00:00.000Z',
        channel: 'mobile_money',
        metadata: { booking_code: 'SNCH-001' }
      }
    })

    const result = await verifyTransaction('SNCH-001-1', SECRET)

    expect(result.status).toBe('success')
    expect(result.amount).toBe(10000)
    expect(result.currency).toBe('GHS')
    expect(result.transactionId).toBe(302961)
    expect(result.metadata.booking_code).toBe('SNCH-001')
  })

  it('URL-encodes the reference', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'ok',
      data: { status: 'success', amount: 100, currency: 'GHS', reference: 'REF/1', id: 1, paid_at: null, channel: 'card', metadata: {} }
    })

    await verifyTransaction('REF/1', SECRET)

    const url = vi.mocked($fetch).mock.calls[0][0] as string
    expect(url).toContain('REF%2F1')
  })

  it('throws when Paystack returns status false', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: false, message: 'Transaction not found', data: null })
    await expect(verifyTransaction('MISSING', SECRET)).rejects.toThrow('Transaction not found')
  })
})

describe('createRefund', () => {
  it('creates a full refund when no amount specified', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'Refund created',
      data: { id: 42, transaction: { id: 302961 }, amount: 10000, currency: 'GHS', status: 'pending' }
    })

    const result = await createRefund(302961, SECRET)

    const callBody = vi.mocked($fetch).mock.calls[0][1]?.body as Record<string, unknown>
    expect(callBody.amount).toBeUndefined()
    expect(result.id).toBe(42)
    expect(result.amount).toBe(10000)
  })

  it('creates a partial refund with the specified amount', async () => {
    vi.mocked($fetch).mockResolvedValue({
      status: true,
      message: 'Refund created',
      data: { id: 43, transaction: 302961, amount: 5000, currency: 'GHS', status: 'pending' }
    })

    const result = await createRefund(302961, SECRET, 5000)

    const callBody = vi.mocked($fetch).mock.calls[0][1]?.body as Record<string, unknown>
    expect(callBody.amount).toBe(5000)
    expect(result.transactionId).toBe(302961)
  })

  it('throws when Paystack returns status false', async () => {
    vi.mocked($fetch).mockResolvedValue({ status: false, message: 'Refund not allowed', data: null })
    await expect(createRefund(1, SECRET)).rejects.toThrow('Refund not allowed')
  })
})

describe('paystackBase (#37)', () => {
  it('talks to Paystack unless a test key and a local stand-in are both set', async () => {
    const { paystackBase } = await import('../../../layers/payments/server/utils/paystack')
    const before = process.env.NUXT_PAYSTACK_API_BASE
    try {
      delete process.env.NUXT_PAYSTACK_API_BASE
      expect(paystackBase('sk_test_x')).toBe('https://api.paystack.co')
      process.env.NUXT_PAYSTACK_API_BASE = 'http://localhost:4010'
      expect(paystackBase('sk_test_x')).toBe('http://localhost:4010')
      // A live key never uses the stand-in (in production; elsewhere it is refused, D132)
      const env = { ...process.env }
      Object.assign(process.env, { RAILWAY_ENVIRONMENT_ID: 'e1', RAILWAY_GIT_BRANCH: 'master', NUXT_SITE_ENV: 'production' })
      try { expect(paystackBase('sk_live_x')).toBe('https://api.paystack.co') }
      finally { for (const k of ['RAILWAY_ENVIRONMENT_ID', 'RAILWAY_GIT_BRANCH', 'NUXT_SITE_ENV']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k] } }
      process.env.NUXT_PAYSTACK_API_BASE = 'http://evil.example.com:80'
      expect(paystackBase('sk_test_x')).toBe('https://api.paystack.co')
    }
    finally {
      if (before === undefined) delete process.env.NUXT_PAYSTACK_API_BASE
      else process.env.NUXT_PAYSTACK_API_BASE = before
    }
  })
})
