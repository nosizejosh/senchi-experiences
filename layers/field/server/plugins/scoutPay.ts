import type { PgBoss } from 'pg-boss'
import { runScoutPay, SCOUT_PAY_QUEUE } from '../utils/scoutPay'

/** Every night at 03:47 Accra time: what scouts earned is written down (#1107, D503), before the clear-out at 04:07 takes businesses past their time. Nothing while it is off. A missed night runs once. Moves no money; logs a count only */
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('pgboss:ready' as never, async (boss: PgBoss) => {
    try {
      if (!(await boss.getQueue(SCOUT_PAY_QUEUE))) await boss.createQueue(SCOUT_PAY_QUEUE, { policy: 'singleton' })
      await boss.work(SCOUT_PAY_QUEUE, async () => {
        const made = await runScoutPay()
        if (made) console.log(`[scouts] ${made} lines of scouts' pay worked out`)
      })
      await boss.schedule(SCOUT_PAY_QUEUE, '47 3 * * *', {}, { tz: 'Africa/Accra', missed: 'once' })
    }
    catch (err) {
      console.error('[scouts] Could not start the nightly pay run:', err)
    }
  })
})
