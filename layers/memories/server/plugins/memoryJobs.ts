import type { PgBoss } from 'pg-boss'
import { clearLeaversContent } from '../utils/contentQueuePhotos'
import { MEMORY_ANNIVERSARY_QUEUE, MEMORY_RETENTION_QUEUE, runMemoryAnniversary, runMemoryRetention } from '../utils/memoryRetention'

/**
 * The album's nightly jobs (#133, D210, D211): at 03:57 Accra time albums
 * 13 months (by default) past their trip are destroyed for good; at 09:07 the first
 * anniversary's note goes to the phones that asked for it (daylight, not
 * the middle of the night). A night the server was down for runs once when
 * it is back. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      for (const q of [MEMORY_RETENTION_QUEUE, MEMORY_ANNIVERSARY_QUEUE]) {
        if (!(await boss.getQueue(q))) await boss.createQueue(q, { policy: 'singleton' })
      }
      await boss.work(MEMORY_RETENTION_QUEUE, async () => {
        const r = await runMemoryRetention()
        console.log(`[memories] ended ${r.albums} albums; ${r.items} items destroyed; ${r.failed} left for tomorrow`)
        // The content queue's words for photos whose adder left the plan (#1101, D512)
        const cleared = await clearLeaversContent()
        if (cleared) console.log(`[memories] ${cleared} taken out of the content queue: whoever added them left`)
      })
      await boss.work(MEMORY_ANNIVERSARY_QUEUE, async () => {
        const r = await runMemoryAnniversary()
        console.log(`[memories] anniversary notes: ${r.due} due, ${r.sent} sent, ${r.held} held, ${r.notSent} not sent`)
      })
      await boss.schedule(MEMORY_RETENTION_QUEUE, '57 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
      await boss.schedule(MEMORY_ANNIVERSARY_QUEUE, '7 9 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[memories] Could not start the nightly album jobs:', err)
    }
  })
})
