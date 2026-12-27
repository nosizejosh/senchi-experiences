/**
 * pg-boss job worker — starts in the same Node process as the Nuxt server.
 * Skips silently when NUXT_DATABASE_URL is not set (CI, local dev without DB).
 *
 * Usage:
 *   const boss = await usePgBoss()   // returns the running PgBoss instance
 *   await boss.send('my-queue', data)
 */

// pg-boss 12 has no default export: use the named export
import { PgBoss } from 'pg-boss'
import { traceJobs } from '../../layers/activity/server/utils/traceContext'

let _boss: PgBoss | undefined

/** True once the worker has started. Used by /api/health. */
export function isPgBossRunning(): boolean {
  return !!_boss
}

export async function usePgBoss(): Promise<PgBoss> {
  if (!_boss) throw new Error('pg-boss is not running — NUXT_DATABASE_URL may not be set')
  return _boss
}

export default defineNitroPlugin(async (nitroApp) => {
  const config = useRuntimeConfig()
  const dbUrl = config.databaseUrl as string | undefined

  if (!dbUrl) {
    console.log('[pg-boss] NUXT_DATABASE_URL not set — job worker disabled')
    return
  }

  // Expiry and retention (e.g. expireInSeconds: 300, deleteAfterSeconds: 7 days)
  // are per-queue options in pg-boss 12: set them in boss.createQueue() when
  // each queue is added (slice 1 onwards), not here.
  const boss = new PgBoss({
    connectionString: dbUrl,
    // Keep the pgboss schema separate from drizzle tables
    schema: 'pgboss',
    // Small pool: Supabase's session pooler connections are shared with the
    // app pool (D19)
    max: Number(process.env.NUXT_PGBOSS_POOL_MAX) || 2,
    application_name: 'senchi-pgboss'
  })

  boss.on('error', (err) => {
    console.error('[pg-boss] Error:', err)
  })

  try {
    await boss.start()
  } catch (err) {
    // Don't take the whole site down if the job worker can't start;
    // /api/health reports worker: false so Railway and Josh can see it.
    console.error('[pg-boss] Failed to start:', err)
    return
  }
  _boss = boss
  // Every job's events carry its queue and run (#990): wrapped before any layer registers one
  traceJobs(boss)

  console.log('[pg-boss] Worker started')
  // Layers register their queues and schedules on this hook (the slots job, #34)
  await nitroApp.hooks.callHook('pgboss:ready' as never, boss as never)

  nitroApp.hooks.hook('close', async () => {
    await boss.stop({ graceful: true })
    console.log('[pg-boss] Worker stopped')
  })
})
