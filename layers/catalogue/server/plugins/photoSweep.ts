import type { PgBoss } from 'pg-boss'
import { PHOTO_SWEEP_QUEUE, sweepListingPhotos } from '../utils/listingPhotos'

/**
 * The nightly job for partners' uploaded photos (#744, D324): at 03:41 Accra
 * time, those no listing or product names any more are destroyed. A night the
 * server was down for runs once when it is back. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PHOTO_SWEEP_QUEUE))) await boss.createQueue(PHOTO_SWEEP_QUEUE, { policy: 'singleton' })
      await boss.work(PHOTO_SWEEP_QUEUE, async () => {
        const r = await sweepListingPhotos()
        console.log(`[photos] ${r.destroyed} unused photos destroyed; ${r.failed} left for tomorrow`)
      })
      await boss.schedule(PHOTO_SWEEP_QUEUE, '41 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[photos] Could not start the nightly photo job:', err)
    }
  })
})
