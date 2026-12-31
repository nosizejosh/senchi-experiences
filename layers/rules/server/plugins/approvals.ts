import type { PgBoss } from 'pg-boss'
import { APPROVALS_QUEUE, lookAtApprovals } from '../approvals/approvals'

/** The approvals' job (#1090, D451): every ten minutes, and at once when something is asked: closes what ran out or has nothing left to do, and tells the team what is new. One at a time. Logs counts only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(APPROVALS_QUEUE))) await boss.createQueue(APPROVALS_QUEUE, { policy: 'singleton', expireInSeconds: 300 })
      await boss.work(APPROVALS_QUEUE, async () => {
        const r = await lookAtApprovals()
        if (r.expired || r.cut || r.withdrawn) console.log(`[approvals] ${r.expired} ran out, ${r.withdrawn} had nothing left to do, ${r.cut} cut off half way`)
      })
      await boss.schedule(APPROVALS_QUEUE, '*/10 * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[approvals] Could not start the approvals\' job:', err)
    }
  })
})
