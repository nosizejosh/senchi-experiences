/**
 * Says once at start-up when this server holds a Paystack key it will refuse
 * (D132): a live key outside production. Payments then answer 503 and nothing
 * reaches Paystack. Never prints the key.
 */
import { LIVE_KEY_REFUSED, paystackKeyMode, siteEnv } from '../utils/liveKeys'

export default defineNitroPlugin(() => {
  const mode = paystackKeyMode(useRuntimeConfig().paystackSecretKey as string | undefined)
  if (mode === 'refused') console.error(`[payments] ${LIVE_KEY_REFUSED} env=${siteEnv()}`)
  else if (mode === 'test' && siteEnv() === 'production') console.warn('[payments] production is running on a Paystack test key: no real money moves until the live key is set (#53)')
})
