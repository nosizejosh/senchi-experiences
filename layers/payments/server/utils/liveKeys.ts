/**
 * Which environment this server is, and the hard block on live Paystack keys
 * outside production (D132, #419, D88's money door).
 *
 * Production is the Railway environment that deploys `master` with
 * NUXT_SITE_ENV=production set on it. Both must hold: the variable alone
 * could be copied onto staging by mistake (Railway's Duplicate Environment
 * copies variables), and staging deploys `develop`, so its branch never
 * matches. Off Railway (a laptop, CI) a server is never production.
 *
 * Outside production only a test key (`sk_test_…`) is used. Any other key is
 * refused before a request leaves the server: every Paystack call goes
 * through `paystackBase()`, which calls `assertPaystackKeyAllowed()`.
 */
import { createError } from 'h3'

export type SiteEnv = 'production' | 'staging' | 'local'
export type PaystackKeyMode = 'none' | 'test' | 'live' | 'refused'

type Env = Record<string, string | undefined>

export function siteEnv(env: Env = process.env): SiteEnv {
  const onRailway = Boolean(env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_ENVIRONMENT_NAME)
  if (!onRailway) return 'local'
  return env.NUXT_SITE_ENV === 'production' && env.RAILWAY_GIT_BRANCH === 'master' ? 'production' : 'staging'
}

/** What kind of key this server holds, never the key itself. */
export function paystackKeyMode(secretKey: string | undefined, env: Env = process.env): PaystackKeyMode {
  const key = (secretKey ?? '').trim()
  if (!key) return 'none'
  if (key.startsWith('sk_test_')) return 'test'
  return siteEnv(env) === 'production' ? 'live' : 'refused'
}

export const LIVE_KEY_REFUSED = 'A live Paystack key is refused outside production (D132): this environment takes test keys only.'

/** Throws 503 before any Paystack call made with a non-test key outside production. */
export function assertPaystackKeyAllowed(secretKey: string | undefined, env: Env = process.env): void {
  if (paystackKeyMode(secretKey, env) === 'refused') {
    throw createError({ statusCode: 503, statusMessage: 'Payments refused here', message: LIVE_KEY_REFUSED })
  }
}

/**
 * The other payout gateways (D12) under the same rule (D132): outside
 * production, Flutterwave only with a test key (`FLWSECK_TEST…`) and PawaPay
 * only on its sandbox. Returns the reason when refused, else null.
 */
export function payoutGatewayRefused(provider: string, keys: { flutterwaveSecretKey?: string, pawapayBaseUrl?: string }, env: Env = process.env): string | null {
  if (siteEnv(env) === 'production') return null
  if (provider === 'flutterwave' && keys.flutterwaveSecretKey && !keys.flutterwaveSecretKey.trim().startsWith('FLWSECK_TEST')) {
    return 'A live Flutterwave key is refused outside production (D132): this environment takes test keys only.'
  }
  if (provider === 'pawapay' && keys.pawapayBaseUrl?.startsWith('http') && !/^https:\/\/api\.sandbox\.pawapay\.io\/?$/.test(keys.pawapayBaseUrl.trim())) {
    return 'PawaPay outside its sandbox is refused outside production (D132).'
  }
  return null
}
