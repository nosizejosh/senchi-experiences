import { CONCIERGE_PROVIDERS, isConciergeProvider, type ConciergeProvider } from '../../shared/utils/concierge'

/** The switch and the model, read when asked so a Railway variable change needs no rebuild (D250) */
export function conciergeEnv(env: Record<string, string | undefined> = process.env) {
  const asked = String(env.NUXT_CONCIERGE_PROVIDER || 'anthropic').trim()
  const provider: ConciergeProvider = isConciergeProvider(asked) ? asked : 'anthropic'
  const key = String(env.NUXT_CONCIERGE_API_KEY || '').trim()
  const base = String(env.NUXT_CONCIERGE_API_BASE || '').trim().replace(/\/$/, '')
  // A stand-in model (the smoke test's) only on localhost and never in production, as for weather and Paystack
  const local = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base) && env.NUXT_SITE_ENV !== 'production'
  return {
    enabled: env.NUXT_CONCIERGE_ENABLED === 'true',
    keySet: key.length > 0,
    key,
    provider,
    model: String(env.NUXT_CONCIERGE_MODEL || '').trim() || CONCIERGE_PROVIDERS[provider].defaultModel,
    baseUrl: local ? base : undefined
  }
}
