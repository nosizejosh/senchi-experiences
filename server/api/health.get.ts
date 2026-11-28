/**
 * GET /api/health
 * Used by Railway health checks and uptime monitors.
 * Always returns 200; db/worker fields are informational.
 */
import { isPgBossRunning } from '../plugins/pgboss'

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
    worker: isPgBossRunning()
  }
})
