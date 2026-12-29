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
import { HOUSEKEEPING, jobPace, paceJobs } from '../utils/jobPace'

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
    // app pool (D19). One, and one more that listens: two in all, as before (D465)
    max: Number(process.env.NUXT_PGBOSS_POOL_MAX) || 1,
    application_name: 'senchi-pgboss',
    ...HOUSEKEEPING
  })

  boss.on('error', (err) => {
    console.error('[pg-boss] Error:', err)
  })

  // Without the wake-up jobs still run, at the slower pace of asking: said, so a slow answer has a reason in the log.
  // Only this one: pg-boss's others can hold a query and its values
  boss.on('warning', (w) => {
    if ((w.data as { type?: string } | undefined)?.type === 'listen_notify_unavailable') console.warn('[pg-boss] No wake-up from the database (LISTEN/NOTIFY): jobs wait to be asked for')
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
  // How often each queue is asked for work (#1241, D465): wrapped before any layer registers one, like the next
  const pace = jobPace()
  await paceJobs(boss, pace)
  // Every job's events carry its queue and run (#990): wrapped before any layer registers one
  traceJobs(boss)

  console.log(`[pg-boss] Worker started: queues asked every ${pace.sweep} s, a waiting guest's every ${pace.guest} s, woken in between`)
  // Layers register their queues and schedules on this hook (the slots job, #34)
  await nitroApp.hooks.callHook('pgboss:ready' as never, boss as never)

  nitroApp.hooks.hook('close', async () => {
    await boss.stop({ graceful: true })
    console.log('[pg-boss] Worker stopped')
  })
})
