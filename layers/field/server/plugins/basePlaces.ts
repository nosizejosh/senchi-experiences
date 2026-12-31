import type { PgBoss } from 'pg-boss'
import { BASE_READ_QUEUE, BASE_READ_STALE_MS, runBaseRead } from '../utils/baseRead'

/** PlacesGH's list (#1306, D482): read when a sys-admin asks, and on the first of each month at 03:13 Accra time once it has been read by hand. Logs counts only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(BASE_READ_QUEUE))) await boss.createQueue(BASE_READ_QUEUE, { policy: 'singleton', expireInSeconds: BASE_READ_STALE_MS / 1000, retryLimit: 3, retryDelay: 3600 })
      await boss.work<{ id?: string }>(BASE_READ_QUEUE, async ([job]) => {
        try { console.log(`[base places] ${await runBaseRead(job?.data?.id ?? null)}`) }
        catch (err) {
          console.log(`[base places] failed: ${(err as Error).message}; tried again in an hour, three times at most`)
          throw err
        }
      })
      await boss.schedule(BASE_READ_QUEUE, '13 3 1 * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[base places] Could not start the reader:', (err as Error).name)
    }
  })
})
