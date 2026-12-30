import type { PgBoss } from 'pg-boss'
import { clearPastPlaces, PLACE_KEEP_QUEUE } from '../utils/placeCache'

/**
 * The nightly clear-out of what map companies' terms no longer let us keep
 * (#1270, D467): at 04:23 Accra time, whichever company answers now. A night
 * the server was down for runs once when it is back. Logs counts only.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(PLACE_KEEP_QUEUE))) await boss.createQueue(PLACE_KEEP_QUEUE, { policy: 'singleton' })
      await boss.work(PLACE_KEEP_QUEUE, async () => {
        const r = await clearPastPlaces()
        console.log(`[places] ${r.answers} places and ${r.roads} roads past their time cleared`)
      })
      await boss.schedule(PLACE_KEEP_QUEUE, '23 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[places] Could not start the nightly clear-out:', (err as Error).name)
    }
  })
})
