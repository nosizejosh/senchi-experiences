/**
 * GET /api/health
 * Used by Railway health checks and uptime monitors.
 * Always returns 200; db/worker fields are informational.
 * version and commit name the running build (#278): testers record them.
 * env and payments say which environment this is and what kind of Paystack
 * key it holds (D132): `test`, `live`, `refused` (a live key outside
 * production, never used) or `none`. Never the key.
 * seller says whether NUXT_PUBLIC_SELLER_NAME is set (`set` or `missing`, D141):
 * unset, the guest pages and footer name no seller. Never the name's value.
 */
import { isPgBossRunning } from '../plugins/pgboss'
import { buildInfo } from '../utils/buildInfo'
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
    ...buildInfo()
  }
})
