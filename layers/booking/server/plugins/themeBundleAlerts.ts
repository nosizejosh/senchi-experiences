import type { PgBoss } from 'pg-boss'
import { THEME_BUNDLE_QUEUE, runThemeBundleAlerts } from '../utils/themeBundleAlerts'

/**
 * A bookable occasion that loses a bundle product is told to the attention
 * addresses, once and again after three days (#485, D265). Every minute,
 * like the other alerts (D129, D189): a run with nothing to say is two
 * small queries and the bookable-themes check System → Themes already runs.
 */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(THEME_BUNDLE_QUEUE))) await boss.createQueue(THEME_BUNDLE_QUEUE, { policy: 'singleton' })
      await boss.work(THEME_BUNDLE_QUEUE, async () => {
        const r = await runThemeBundleAlerts()
        if (r.raised || r.cleared || r.told || r.notSent) console.log(`[themes] bundle gaps: ${r.raised} new, ${r.cleared} closed, ${r.told} told by email, ${r.notSent} not sent`)
      })
      await boss.schedule(THEME_BUNDLE_QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[themes] Could not start the bundle alerts:', err)
    }
  })
})
