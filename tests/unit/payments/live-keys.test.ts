/**
 * D132 (#419): a live Paystack key works only in production, which is the
 * Railway environment deploying master with NUXT_SITE_ENV=production. Anywhere
 * else every Paystack call is refused before it leaves the server.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertPaystackKeyAllowed, payoutGatewayRefused, paystackKeyMode, siteEnv } from '../../../layers/payments/server/utils/liveKeys'

const PROD = { RAILWAY_ENVIRONMENT_ID: 'e1', RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_GIT_BRANCH: 'master', NUXT_SITE_ENV: 'production' }
// Staging today: Railway named it "production" (D118), it deploys develop
const STAGING = { RAILWAY_ENVIRONMENT_ID: 'e2', RAILWAY_ENVIRONMENT_NAME: 'production', RAILWAY_GIT_BRANCH: 'develop' }

describe('siteEnv (D132)', () => {
  it('is production only on Railway, from master, with NUXT_SITE_ENV=production', () => {
    expect(siteEnv(PROD)).toBe('production')
    expect(siteEnv(STAGING)).toBe('staging')
    // The variable copied onto staging by Duplicate Environment is not enough
    expect(siteEnv({ ...STAGING, NUXT_SITE_ENV: 'production' })).toBe('staging')
    // Master without the variable is not enough either
    expect(siteEnv({ ...PROD, NUXT_SITE_ENV: undefined })).toBe('staging')
    // A deploy not from GitHub (no branch) is not production
    expect(siteEnv({ ...PROD, RAILWAY_GIT_BRANCH: undefined })).toBe('staging')
    // Off Railway: a laptop or CI is never production, whatever it sets
    expect(siteEnv({ NUXT_SITE_ENV: 'production', RAILWAY_GIT_BRANCH: 'master' })).toBe('local')
    expect(siteEnv({})).toBe('local')
  })
})

describe('paystackKeyMode and the block (D132)', () => {
  it('takes test keys everywhere and any other key only in production', () => {
    expect(paystackKeyMode(undefined, STAGING)).toBe('none')
    expect(paystackKeyMode('  ', STAGING)).toBe('none')
    expect(paystackKeyMode('sk_test_abc', STAGING)).toBe('test')
    expect(paystackKeyMode('sk_test_abc', PROD)).toBe('test')
    expect(paystackKeyMode('sk_live_abc', PROD)).toBe('live')
    expect(paystackKeyMode('sk_live_abc', STAGING)).toBe('refused')
    expect(paystackKeyMode(' sk_live_abc', {})).toBe('refused')
    // Not a test key is enough to refuse: a mistyped or unknown key never reaches Paystack from staging
    expect(paystackKeyMode('pk_live_abc', STAGING)).toBe('refused')
  })

  it('throws 503 for a refused key and lets the rest through', () => {
    expect(() => assertPaystackKeyAllowed('sk_test_abc', STAGING)).not.toThrow()
    expect(() => assertPaystackKeyAllowed('sk_live_abc', PROD)).not.toThrow()
    try {
      assertPaystackKeyAllowed('sk_live_abc', STAGING)
      expect.unreachable()
    }
    catch (e: unknown) {
      const err = e as { statusCode?: number, message?: string }
      expect(err.statusCode).toBe(503)
      expect(String(err.message)).toContain('D132')
      expect(String(err.message)).not.toContain('sk_live_abc')
    }
  })
})

describe('every Paystack call goes through the block (D132)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('refuses checkout, verify and refunds with a live key off production, before any request', async () => {
    const fetch = vi.fn(async () => ({ status: true, data: {} }))
    vi.stubGlobal('$fetch', fetch)
    const { initializeCheckout, verifyTransaction, createRefund, listTransactions, paystackBase } = await import('../../../layers/payments/server/utils/paystack')
    // Unit tests run off Railway: local
    expect(() => paystackBase('sk_live_x')).toThrow(/D132/)
    await expect(initializeCheckout({ amountPesewas: 100, email: 'a@b.c', reference: 'SNCH-1-1', bookingCode: 'SNCH-1' }, 'sk_live_x')).rejects.toThrow(/D132/)
    await expect(verifyTransaction('SNCH-1-1', 'sk_live_x')).rejects.toThrow(/D132/)
    await expect(createRefund(1, 'sk_live_x', 100)).rejects.toThrow(/D132/)
    await expect(listTransactions('2026-12-01', '2026-12-02', 'sk_live_x')).rejects.toThrow(/D132/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails a transfer clearly, never "unclear", so a payout is never left sending', async () => {
    const fetch = vi.fn(async () => ({ status: true, data: { transfer_code: 'TRF_1', status: 'success' } }))
    vi.stubGlobal('$fetch', fetch)
    const { createPaystackPayoutAdapter } = await import('../../../layers/payments/server/services/payouts/adapters/paystack')
    const adapter = createPaystackPayoutAdapter({ secretKey: 'sk_live_x' })
    const res = await adapter.disburse({ amountPesewas: 1000, recipientCode: 'RCP_1', reason: 'test', reference: 'snch_po_1', currency: 'GHS' } as Parameters<typeof adapter.disburse>[0])
    expect(res.success).toBe(false)
    expect(res.status).toBe('failed')
    expect((res as { unclear?: boolean }).unclear).toBeUndefined()
    expect(res.error).toContain('D132')
    await expect(adapter.createRecipient({ name: 'x', phone: '0241234567', network: 'MTN', country: 'GH' } as Parameters<typeof adapter.createRecipient>[0])).rejects.toThrow(/D132/)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('no Paystack address outside paystackBase (D132)', () => {
  it('names api.paystack.co only in layers/payments/server/utils/paystack.ts, so no call skips the block', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs')
    const { join } = await import('node:path')
    const found: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name.startsWith('.')) continue
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|mjs|js|vue)$/.test(name) && readFileSync(p, 'utf8').includes('api.paystack.co')) found.push(p)
      }
    }
    for (const root of ['server', 'layers', 'app']) walk(root)
    expect(found).toEqual([join('layers', 'payments', 'server', 'utils', 'paystack.ts')])
  })
})

describe('the other payout gateways (D132)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('takes Flutterwave test keys and the PawaPay sandbox anywhere, live ones only in production', () => {
    expect(payoutGatewayRefused('flutterwave', { flutterwaveSecretKey: 'FLWSECK_TEST-1' }, STAGING)).toBeNull()
    expect(payoutGatewayRefused('flutterwave', { flutterwaveSecretKey: 'FLWSECK-live' }, STAGING)).toContain('D132')
    expect(payoutGatewayRefused('flutterwave', { flutterwaveSecretKey: 'FLWSECK-live' }, PROD)).toBeNull()
    expect(payoutGatewayRefused('pawapay', {}, STAGING)).toBeNull()
    expect(payoutGatewayRefused('pawapay', { pawapayBaseUrl: 'https://api.sandbox.pawapay.io' }, STAGING)).toBeNull()
    expect(payoutGatewayRefused('pawapay', { pawapayBaseUrl: 'https://api.pawapay.io' }, STAGING)).toContain('D132')
    expect(payoutGatewayRefused('pawapay', { pawapayBaseUrl: 'https://api.pawapay.io' }, PROD)).toBeNull()
    expect(payoutGatewayRefused('paystack', {}, STAGING)).toBeNull()
  })

  it('a payout routed to a live Flutterwave key off production fails before any request', async () => {
    const fetch = vi.fn(async () => ({ status: 'success', data: { id: 1, status: 'NEW' } }))
    vi.stubGlobal('$fetch', fetch)
    const { createPayoutService } = await import('../../../layers/payments/server/services/payouts')
    const svc = createPayoutService({ enabled: true, gatewayByCountry: { GH: 'flutterwave' }, flutterwaveSecretKey: 'FLWSECK-live' })
    const res = await svc.disburse({ country: 'GH', amountPesewas: 1000, recipientCode: 'R', reason: 'x', reference: 'r1', currency: 'GHS' } as Parameters<typeof svc.disburse>[0])
    expect(res).toMatchObject({ success: false, status: 'failed', provider: 'flutterwave' })
    expect(res.error).toContain('D132')
    expect(() => svc.createRecipient({ country: 'GH', name: 'x', phone: '0241234567', network: 'MTN' } as Parameters<typeof svc.createRecipient>[0])).toThrow(/D132/)
    expect(fetch).not.toHaveBeenCalled()
  })
})
