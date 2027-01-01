import type { PgBoss } from 'pg-boss'
import { tellGuideOpenings } from '../utils/guideWaits'

const QUEUE = 'guide.opened'

/** Each minute (#1128, D516): people who asked are told once a place on the guide can be booked. Nothing while the guide is off. Logs the place's address and how it went, never who */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(QUEUE))) await boss.createQueue(QUEUE, { policy: 'singleton' })
      await boss.work(QUEUE, async () => {
        for (const l of await tellGuideOpenings()) console.log(`[guide] ${l}`)
      })
      await boss.schedule(QUEUE, '* * * * *', {}, { tz: 'Africa/Accra' })
    }
    catch (err) {
      console.error('[guide] Could not start its job:', (err as Error).name)
    }
  })
})
