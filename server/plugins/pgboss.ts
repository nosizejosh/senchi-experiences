/**
 * pg-boss job worker — starts in the same Node process as the Nuxt server.
 * Skips silently when NUXT_DATABASE_URL is not set (CI, local dev without DB).
 *
 * Usage:
 *   const boss = await usePgBoss()   // returns the running PgBoss instance
 *   await boss.send('my-queue', data)
 */

import PgBoss from 'pg-boss'

let _boss: PgBoss | undefined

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

  const boss = new PgBoss({
    connectionString: dbUrl,
    // Keep the pgboss schema separate from drizzle tables
    schema: 'pgboss',
    // Stale job threshold: fail jobs that have been in-progress > 5 min
    expireInSeconds: 300,
    // Retain completed/failed jobs for 7 days for debugging
    deleteAfterSeconds: 7 * 24 * 60 * 60
  })

  boss.on('error', (err) => {
    console.error('[pg-boss] Error:', err)
  })

  await boss.start()
  _boss = boss

  console.log('[pg-boss] Worker started')

  nitroApp.hooks.hook('close', async () => {
    await boss.stop({ graceful: true })
    console.log('[pg-boss] Worker stopped')
  })
})
