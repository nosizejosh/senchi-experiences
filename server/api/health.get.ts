/**
 * GET /api/health
 * Used by Railway health checks and uptime monitors.
 * Always returns 200; db/worker fields are informational.
 * version and commit name the running build (#278): testers record them.
 * built is when the running build was made, which the check scripts compare
 * with .output (#1362, D521); null in production and on a dev server.
 * env and payments say which environment this is and what kind of Paystack
 * key it holds (D132): `test`, `live`, `refused` (a live key outside
 * production, never used) or `none`. Never the key.
 * brand says where the platform's name comes from (D355): `set` (NUXT_PUBLIC_BRAND_NAME),
 * `retired` (still an old app-name setting) or `missing` (the default; receipts wait for it).
 * seller says whether NUXT_PUBLIC_SELLER_NAME is set (`set` or `missing`, D141):
 * unset, the guest pages and footer name no seller. Never the name's value.
 */
import { buildStamp } from '../plugins/build-stamp'
import { isPgBossRunning } from '../plugins/pgboss'
import { buildInfo } from '../utils/buildInfo'
import { brandSource } from '../../layers/themes/shared/utils/siteBrand'
import { paystackKeyMode, siteEnv } from '../../layers/payments/server/utils/liveKeys'

export default defineEventHandler(async () => {
  const config = useRuntimeConfig()

  let dbOk = false
  if (config.databaseUrl) {
    try {
      const { getPgPool } = await import('../utils/drivers')
      const client = await getPgPool().connect()
      await client.query('SELECT 1')
      client.release()
      dbOk = true
    } catch {
      dbOk = false
    }
  }

  return {
    ok: true,
    ts: new Date().toISOString(),
    db: dbOk,
    worker: isPgBossRunning(),
    env: siteEnv(),
    payments: paystackKeyMode(config.paystackSecretKey as string | undefined),
    seller: config.public.sellerName ? 'set' : 'missing',
    brand: brandSource(),
    ...buildInfo(),
    built: siteEnv() === 'production' ? null : buildStamp()
  }
})
