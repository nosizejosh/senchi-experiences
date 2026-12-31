import type { PgBoss } from 'pg-boss'
import { TIPS_NIGHT_QUEUE, TIPS_QUEUE } from '../utils/tipQueue'
import { runTips } from '../utils/tipRewards'
import { clearOldTips } from '../utils/tips'

/** Spotters' tips (#1110): each hour, what came of them, what may be given and who to tell, or at once after an answer; and every night, old photos and spotters nobody has heard from. Does nothing while tips are off, but for the clear-out. Logs counts only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(TIPS_QUEUE))) await boss.createQueue(TIPS_QUEUE, { policy: 'singleton' })
      await boss.work(TIPS_QUEUE, async () => { console.log(`[tips] ${await runTips()}`) })
      await boss.schedule(TIPS_QUEUE, '41 * * * *', {}, { tz: 'Africa/Accra' })
      if (!(await boss.getQueue(TIPS_NIGHT_QUEUE))) await boss.createQueue(TIPS_NIGHT_QUEUE, { policy: 'singleton' })
      await boss.work(TIPS_NIGHT_QUEUE, async () => {
        const r = await clearOldTips()
        console.log(`[tips] ${r.photos} photos and ${r.spotters} spotters past their time cleared`)
      })
      await boss.schedule(TIPS_NIGHT_QUEUE, '23 4 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[tips] Could not start the jobs:', (err as Error).name)
    }
  })
})
