import type { PgBoss } from 'pg-boss'
import { clearOpsDrafts, OPS_TIDY_QUEUE } from '../utils/opsDrafts'

/** Every night at 03:41 Accra time (#1092): drafts used or dropped, past the days they are kept. Logs counts only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(OPS_TIDY_QUEUE))) await boss.createQueue(OPS_TIDY_QUEUE, { policy: 'singleton' })
      await boss.work(OPS_TIDY_QUEUE, async () => {
        const { deleted } = await clearOpsDrafts()
        if (deleted) console.log(`[ops] ${deleted} old drafts deleted`)
      })
      await boss.schedule(OPS_TIDY_QUEUE, '41 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[ops] Could not start its nightly tidy:', (err as Error).name)
    }
  })
})
