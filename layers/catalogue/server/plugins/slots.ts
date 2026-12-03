import type { PgBoss } from 'pg-boss'
import { SLOT_QUEUE, syncSlots } from '../utils/slotSync'

/**
 * Slots job (#34): when the pg-boss worker is up, make the queue, run it
 * nightly at 02:15 Ghana time for every product, once at start to catch up,
 * and for one product whenever its schedule changes (queueSlotSync).
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(SLOT_QUEUE))) await boss.createQueue(SLOT_QUEUE)
      await boss.work<{ productIds?: string[] }>(SLOT_QUEUE, async (jobs) => {
        for (const job of jobs) {
          const c = await syncSlots(job.data?.productIds)
          console.log(`[slots] ${c.products} products: ${c.inserted} added, ${c.updated} changed, ${c.removed} removed, ${c.closed} closed`)
        }
      })
      await boss.schedule(SLOT_QUEUE, '15 2 * * *', {}, { tz: 'Africa/Accra' })
      await boss.send(SLOT_QUEUE, {})
    }
    catch (err) {
      console.error('[slots] Could not start the slots job:', err)
    }
  })
})
