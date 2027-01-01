import type { PgBoss } from 'pg-boss'

/**
 * Cars for hire (#1118, D527): every night at 00:25 Ghana time, just after
 * the partner checks, and once at start, count again the cars that can go. A
 * paper whose last day was yesterday takes its car away before the morning.
 */
export const FLEET_QUEUE = 'catalogue.fleet'

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(FLEET_QUEUE))) await boss.createQueue(FLEET_QUEUE)
      await boss.work(FLEET_QUEUE, async () => {
        const off = await syncFleetProducts({ reason: 'no car can go' })
        if (off.length) console.log(`[fleet] ${off.length} ride(s) taken off sale: no car can go`)
      })
      await boss.schedule(FLEET_QUEUE, '25 0 * * *', {}, { tz: 'Africa/Accra' })
      await boss.send(FLEET_QUEUE, {})
    }
    catch (err) {
      console.error('[fleet] Could not start the cars job:', err)
    }
  })
})
