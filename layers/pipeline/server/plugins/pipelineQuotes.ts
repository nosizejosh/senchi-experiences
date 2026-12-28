import type { PgBoss } from 'pg-boss'
import { keepQuoteTimes, PIPELINE_QUOTE_QUEUE } from '../utils/leads'

/**
 * When a lead's request got its first quote (#1095, D440): looked for every
 * minute (`keepQuoteTimes()`). The time kept is the quote's own, never this
 * job's. Logs carry booking codes only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PIPELINE_QUOTE_QUEUE))) await boss.createQueue(PIPELINE_QUOTE_QUEUE, { policy: 'singleton' })
      await boss.work(PIPELINE_QUOTE_QUEUE, async () => {
        for (const code of await keepQuoteTimes()) console.log(`[pipeline] ${code} was quoted: its time is kept`)
      })
      await boss.schedule(PIPELINE_QUOTE_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[pipeline] Could not start the quote job:', err)
    }
  })
})
