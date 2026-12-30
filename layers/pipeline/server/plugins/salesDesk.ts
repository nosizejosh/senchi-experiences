import type { PgBoss } from 'pg-boss'
import { lookAtSalesDesk, SALES_DESK_QUEUE } from '../utils/salesDesk'

/**
 * The Sales desk's look (#1096, D472, D473): each hour at 27 minutes past.
 * One at a time; a look somebody asks for takes its turn. With the desk off,
 * as it starts, it does nothing. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      // Longer than the most drafts a look may write take, two calls each at their longest
      if (!(await boss.getQueue(SALES_DESK_QUEUE))) await boss.createQueue(SALES_DESK_QUEUE, { policy: 'singleton', expireInSeconds: 5400 })
      await boss.work(SALES_DESK_QUEUE, async () => {
        const r = await lookAtSalesDesk()
        if (r.drafted || r.failed || r.batch) console.log(`[sales-desk] ${r.drafted} drafted, ${r.failed} left for a person${r.batch ? ', a batch proposed' : ''}`)
      })
      await boss.schedule(SALES_DESK_QUEUE, '27 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[sales-desk] Could not start its job:', err)
    }
  })
})
