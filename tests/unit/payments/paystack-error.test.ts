import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('createError', (opts: { message?: string }) => Object.assign(new Error(opts.message), opts))

const { paystackError } = await import('../../../layers/payments/server/utils/paystackError')

describe('paystackError (D23)', () => {
  it('passes Paystack\'s own message through as a 502', () => {
    const fetchErr = { data: { status: false, message: 'Duplicate Transaction Reference' }, message: '[POST] 400' }
    try {
      paystackError(fetchErr)
      expect.unreachable()
    } catch (err) {
      const e = err as Error & { statusCode?: number }
      expect(e.statusCode).toBe(502)
      expect(e.message).toBe('Paystack: Duplicate Transaction Reference')
    }
  })

  it('falls back to the network error when Paystack gave no body', () => {
    try {
      paystackError(new Error('fetch failed'))
      expect.unreachable()
    } catch (err) {
      const e = err as Error & { statusCode?: number }
      expect(e.statusCode).toBe(502)
      expect(e.message).toBe('Paystack: fetch failed')
    }
  })
})
